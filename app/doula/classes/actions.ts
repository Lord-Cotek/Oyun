"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HOUR, allowAll } from "@/lib/rate-limit";
import { notify } from "@/lib/notify";
import { doulaOf } from "@/lib/doula";
import { CLASS_ABOUT_MAX, CLASS_TITLE_MAX, classNotice, classWhen, wallTimeToInstant } from "@/lib/doula-courses";
import { cleanLink, faithFold, isAudience, lessonVisibleTo } from "@/lib/doula-lessons";
import { firstName } from "@/lib/names";

type Result = { ok: boolean; error?: string; id?: string; message?: string };

async function me() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula/classes");
  const [doula, user] = await Promise.all([
    doulaOf(session.user.id),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { timeZone: true } }),
  ]);
  return { userId: session.user.id, doula, tz: user?.timeZone || "UTC" };
}
const NONE = { ok: false as const, error: "Set up your doula account first." };

function refresh(id?: string) {
  revalidatePath("/doula/classes");
  if (id) revalidatePath(`/doula/classes/${id}`);
  revalidatePath("/my-doula");
}

type ClassInput = {
  title?: string;
  about?: string;
  startsLocal?: string;
  tz?: string;
  minutes?: number | string;
  place?: string;
  onlineUrl?: string;
  capacity?: number | string | null;
  faith?: boolean;
  audience?: string;
  showNames?: boolean;
};

function zoneOk(z: unknown): string | null {
  const s = String(z ?? "");
  if (!s || s.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: s }).format(new Date());
    return s;
  } catch {
    return null;
  }
}

/** Her form, made safe. The time is read on her own clock. */
function cleanClass(raw: ClassInput, tz: string) {
  const title = String(raw.title ?? "").replace(/\s+/g, " ").trim().slice(0, CLASS_TITLE_MAX);
  if (!title) return { ok: false as const, error: "Give the class a name." };
  const startsAt = wallTimeToInstant(String(raw.startsLocal ?? ""), zoneOk(raw.tz) ?? tz);
  if (!startsAt) return { ok: false as const, error: "Choose the date and time." };
  const place = String(raw.place ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 300) || null;
  const onlineUrl = cleanLink(raw.onlineUrl);
  if (String(raw.onlineUrl ?? "").trim() && !onlineUrl) return { ok: false as const, error: "That meeting link doesn’t look like a web address." };
  if (!place && !onlineUrl) return { ok: false as const, error: "Say where it is, or add the meeting link." };
  const minutes = Math.max(15, Math.min(8 * 60, Math.round(Number(raw.minutes) || 90)));
  const cap = Math.round(Number(raw.capacity));
  return {
    ok: true as const,
    data: {
      title,
      about: String(raw.about ?? "").replace(/\r\n?/g, "\n").trim().slice(0, CLASS_ABOUT_MAX) || null,
      startsAt,
      minutes,
      place,
      onlineUrl,
      capacity: Number.isFinite(cap) && cap > 0 ? Math.min(cap, 500) : null,
      faith: raw.faith === true,
      audience: isAudience(raw.audience) ? raw.audience : "BOTH",
      showNames: raw.showNames === true,
    },
  };
}

/** Tell the families of a class, each member it is for, in their own words and time zone. */
async function tellFamilies(
  classId: string,
  kind: "invite" | "changed" | "cancelled",
  opts: { linkIds?: string[]; skipNo?: boolean } = {},
) {
  const k = await prisma.doulaClass.findUnique({
    where: { id: classId },
    select: {
      id: true,
      title: true,
      startsAt: true,
      faith: true,
      audience: true,
      doula: { select: { displayName: true } },
      seats: {
        where: { ...(opts.linkIds ? { linkId: { in: opts.linkIds } } : {}), ...(opts.skipNo ? { OR: [{ answer: null }, { answer: "YES" }] } : {}), link: { endedAt: null } },
        select: {
          link: {
            select: {
              partnerSees: true,
              journey: { select: { memberships: { where: { role: { in: ["MOTHER", "PARTNER"] } }, select: { role: true, user: { select: { id: true, voice: true, timeZone: true } } } } } },
            },
          },
        },
      },
    },
  });
  if (!k) return;
  const first = (firstName(k.doula.displayName) ?? "Your doula");
  for (const s of k.seats) {
    for (const m of s.link.journey.memberships) {
      if (!lessonVisibleTo(k.audience, m.role, s.link.partnerSees)) continue;
      const w = classNotice(first, kind, k.title, classWhen(k.startsAt, m.user.timeZone || "UTC"), faithFold(k.faith, m.user.voice));
      await notify({ userId: m.user.id, type: "doula", title: w.title, body: w.body, href: `/my-doula#class-${k.id}` }).catch(() => {});
    }
  }
}

export async function createClass(input: ClassInput): Promise<Result> {
  const { userId, doula, tz } = await me();
  if (!doula) return NONE;
  if (!(await allowAll([[`doula-class:${userId}`, 40, HOUR]]))) return { ok: false, error: "That is a lot of classes in an hour. Please try again later." };
  const c = cleanClass(input, tz);
  if (!c.ok) return c;
  if (c.data.startsAt.getTime() < Date.now() - 3_600_000) return { ok: false, error: "That time has already passed." };
  const k = await prisma.doulaClass.create({ data: { doulaId: doula.id, ...c.data }, select: { id: true } });
  refresh(k.id);
  return { ok: true, id: k.id };
}

/**
 * Change a class. If the time or place moves, the families still coming are
 * told — and a reminder already sent for the old time will be sent again.
 */
export async function updateClass(id: string, input: ClassInput): Promise<Result> {
  const { doula, tz } = await me();
  if (!doula) return NONE;
  const before = await prisma.doulaClass.findFirst({ where: { id: String(id), doulaId: doula.id }, select: { id: true, startsAt: true, place: true, onlineUrl: true, cancelledAt: true } });
  if (!before) return { ok: false, error: "That class is not yours." };
  if (before.cancelledAt) return { ok: false, error: "That class is cancelled." };
  const c = cleanClass(input, tz);
  if (!c.ok) return c;
  const moved = c.data.startsAt.getTime() !== before.startsAt.getTime();
  const shifted = moved || c.data.place !== before.place || c.data.onlineUrl !== before.onlineUrl;
  await prisma.doulaClass.update({ where: { id: before.id }, data: { ...c.data, ...(moved ? { remindedAt: null } : {}) } });
  if (shifted) await tellFamilies(before.id, "changed", { skipNo: true });
  refresh(before.id);
  return { ok: true, message: shifted ? "Saved — the families invited have been told." : "Saved." };
}

export async function cancelClass(id: string): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  const done = await prisma.doulaClass.updateMany({ where: { id: String(id), doulaId: doula.id, cancelledAt: null }, data: { cancelledAt: new Date() } });
  if (!done.count) return { ok: false, error: "That class is not yours, or already cancelled." };
  await tellFamilies(String(id), "cancelled", { skipNo: true });
  refresh(String(id));
  return { ok: true };
}

/** Invite families: her own live ones. Each family is invited once. */
export async function inviteToClass(classId: string, linkIds: string[]): Promise<Result> {
  const { userId, doula } = await me();
  if (!doula) return NONE;
  if (!(await allowAll([[`doula-class-invite:${userId}`, 300, HOUR]]))) return { ok: false, error: "Please try again later." };
  const k = await prisma.doulaClass.findFirst({ where: { id: String(classId), doulaId: doula.id, cancelledAt: null }, select: { id: true, startsAt: true } });
  if (!k) return { ok: false, error: "That class is not yours, or it is cancelled." };
  if (k.startsAt.getTime() < Date.now()) return { ok: false, error: "That class has already started." };
  const ids = [...new Set((Array.isArray(linkIds) ? linkIds : []).map(String))].slice(0, 200);
  const links = await prisma.doulaLink.findMany({ where: { id: { in: ids }, doulaId: doula.id, endedAt: null }, select: { id: true } });
  if (!links.length) return { ok: false, error: "Choose at least one family." };
  const already = new Set((await prisma.doulaSeat.findMany({ where: { classId: k.id, linkId: { in: links.map((l) => l.id) } }, select: { linkId: true } })).map((s) => s.linkId));
  const fresh = links.filter((l) => !already.has(l.id)).map((l) => l.id);
  if (!fresh.length) return { ok: true, message: "Those families are already invited." };
  await prisma.doulaSeat.createMany({ data: fresh.map((linkId) => ({ classId: k.id, linkId })), skipDuplicates: true });
  await tellFamilies(k.id, "invite", { linkIds: fresh });
  refresh(k.id);
  return { ok: true, message: `Invited ${fresh.length} ${fresh.length === 1 ? "family" : "families"}.` };
}
