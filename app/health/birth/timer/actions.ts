"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { logAccess, type LogAccess } from "@/lib/health-log-db";
import { LABOUR_NOTE_MAX, cleanTapTime } from "@/lib/labour";
import { tellDoulasLabour } from "@/lib/doula-labour";
import { labourStarting } from "@/lib/doula-rules";
import { notify } from "@/lib/notify";
import { onceNotice, releaseOnce } from "@/lib/once-notice";
import { localDay } from "@/lib/medication";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * The contraction timer is part of the health log and is open to the same
 * people: her, and her partner unless she keeps the log to herself.
 */
async function access(): Promise<LogAccess | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  const active = await getActiveMembership(session.user.id);
  if (!active) return null;
  return logAccess(session.user.id, active.journey.id);
}

const NOPE = { ok: false as const, error: "The health log is kept by the two of you." };

/** More than anybody times by hand; past it, the oldest must be cleared first. */
const MAX_KEPT = 600;

function refresh() {
  revalidatePath("/health/birth/timer");
  revalidatePath("/health/birth");
}

/**
 * A contraction has begun. `at` is when the button was pressed on the phone,
 * so a slow connection does not stretch it — see cleanTapTime.
 *
 * If one is already running (the other phone pressed first), that one is
 * returned and nothing new is made: two people timing the same contraction
 * must not turn it into two.
 */
export async function startContraction(at?: string): Promise<Result<{ id: string; startedAt: string }>> {
  const a = await access();
  if (!a) return NOPE;
  const running = await prisma.contraction.findFirst({
    where: { journeyId: a.journeyId, endedAt: null },
    orderBy: { startedAt: "desc" },
    select: { id: true, startedAt: true },
  });
  if (running) return { ok: true, id: running.id, startedAt: running.startedAt.toISOString() };
  const count = await prisma.contraction.count({ where: { journeyId: a.journeyId } });
  if (count >= MAX_KEPT) return { ok: false, error: "The list is full. Clear the old ones to start again." };
  const c = await prisma.contraction.create({
    data: { journeyId: a.journeyId, recordedById: a.userId, startedAt: cleanTapTime(at, new Date()) },
    select: { id: true, startedAt: true },
  });
  // Her doula, if she shares her contractions — only at the start of a
  // stretch. Never allowed to stop the timer.
  await tellDoulasLabour(a.journeyId, c.id, c.startedAt).catch(() => {});
  // And the one beside her, at the start of a stretch: once a day, whichever
  // phone pressed first. Never allowed to stop the timer either.
  await tellHouseholdLabour(a, c.id, c.startedAt).catch(() => {});
  refresh();
  return { ok: true, id: c.id, startedAt: c.startedAt.toISOString() };
}

/** It has eased. Never ends before it began. */
export async function stopContraction(id: string, at?: string): Promise<Result> {
  const a = await access();
  if (!a) return NOPE;
  const c = await prisma.contraction.findFirst({ where: { id, journeyId: a.journeyId }, select: { id: true, startedAt: true, endedAt: true } });
  if (!c) return { ok: false, error: "That one is no longer on the list." };
  if (c.endedAt) return { ok: true };
  const end = cleanTapTime(at, new Date());
  await prisma.contraction.update({
    where: { id: c.id },
    data: { endedAt: new Date(Math.max(end.getTime(), c.startedAt.getTime() + 1000)) },
  });
  refresh();
  return { ok: true };
}

/** Taking one off: a mis-tap, or one that was never stopped. */
export async function removeContraction(id: string): Promise<Result> {
  const a = await access();
  if (!a) return NOPE;
  await prisma.contraction.deleteMany({ where: { id, journeyId: a.journeyId } });
  refresh();
  return { ok: true };
}

/** Starting afresh: yesterday's false start should not sit in today's averages. */
export async function clearContractions(): Promise<Result> {
  const a = await access();
  if (!a) return NOPE;
  await prisma.contraction.deleteMany({ where: { journeyId: a.journeyId } });
  refresh();
  return { ok: true };
}

/**
 * What her own hospital told her about when to come in, in their words.
 * The only "when to go" this page ever shows.
 */
export async function saveLabourNote(text: string): Promise<Result> {
  const a = await access();
  if (!a) return NOPE;
  const note = String(text ?? "").replace(/\r\n?/g, "\n").trim().slice(0, LABOUR_NOTE_MAX) || null;
  await prisma.healthLogSettings.upsert({
    where: { journeyId: a.journeyId },
    create: { journeyId: a.journeyId, labourNote: note, updatedById: a.userId },
    update: { labourNote: note, updatedById: a.userId },
  });
  refresh();
  return { ok: true };
}

/** "2027-02-10" where the person timing is: one labour, one notice. */
function labourKey(a: LogAccess, at: Date): string {
  return `labour:${a.journeyId}:${localDay(at, a.timeZone || "UTC")}`;
}

/**
 * Labour has (perhaps) begun: tell her husband — or her, if he pressed it —
 * that contractions are being timed. Only at the start of a stretch, the
 * same rule her doula is told by, and once a day per person.
 */
async function tellHouseholdLabour(a: LogAccess, contractionId: string, startedAt: Date): Promise<void> {
  const before = await prisma.contraction.findFirst({
    where: { journeyId: a.journeyId, id: { not: contractionId }, startedAt: { lt: startedAt } },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  if (!labourStarting(before?.startedAt, startedAt)) return;
  const others = await prisma.membership.findMany({
    where: { journeyId: a.journeyId, role: { in: ["MOTHER", "PARTNER"] }, userId: { not: a.userId } },
    select: { userId: true },
  });
  const her = a.motherName.trim().split(/\s+/)[0] || "She";
  // While she keeps the log to herself the timer is closed to him, so a link
  // to it would open on a page that says so. He is still told — labour is
  // the one thing the one beside her must not miss — and sent home instead.
  const timerOpenToOther = a.audience !== "MOTHER";
  for (const o of others) {
    if (!(await onceNotice(o.userId, labourKey(a, startedAt)))) continue;
    const toTimer = !a.isMother || timerOpenToOther;
    await notify({
      userId: o.userId,
      type: "labour",
      title: a.isMother ? `${her} has started timing contractions.` : "Contractions are being timed.",
      body: toTimer ? "Open the timer to follow along." : "Stay close today.",
      href: toTimer ? "/health/birth/timer" : "/journey",
      journeyId: a.journeyId,
      // Push and the bell, never email — as for her doula: labour is health.
    });
  }
}

/** The two things worth saying from the timer, in one tap each. */
export type LabourNews = "waters" | "heading_in";

/** A notice of the same words to the same person in this long is the same news. */
const SAID_WITHIN_MS = 12 * 60 * 60 * 1000;

/**
 * "Tell them": her waters have broken, or they are heading in.
 *
 * Goes to the other of the two and to each doula she shares her labour with
 * (DoulaLink.shareLabour — the rule lib/doula-labour.ts follows), and to
 * nobody else: the circle is asked separately, and only if she asks. Said
 * once per kind of news per person in half a day, so a second tap, or both
 * phones pressing, is one notice and not two. Push and the bell only, never
 * email: labour is health.
 */
export async function tellLabourNews(
  kind: LabourNews,
): Promise<Result<{ sent: string[]; already: string[] }>> {
  const a = await access();
  if (!a) return NOPE;
  if (kind !== "waters" && kind !== "heading_in") return { ok: false, error: "That isn't something the timer can send." };
  if (!a.journeyActive) return { ok: false, error: "This journey is no longer asking." };

  const her = a.motherName.trim().split(/\s+/)[0] || "She";
  const [others, links, me] = await Promise.all([
    prisma.membership.findMany({
      where: { journeyId: a.journeyId, role: { in: ["MOTHER", "PARTNER"] }, userId: { not: a.userId } },
      select: { userId: true, user: { select: { name: true } } },
    }),
    prisma.doulaLink.findMany({
      where: { journeyId: a.journeyId, endedAt: null, shareLabour: true },
      select: { id: true, doula: { select: { userId: true, displayName: true } } },
    }),
    prisma.user.findUnique({ where: { id: a.userId }, select: { name: true } }),
  ]);
  const actor = me?.name?.trim().split(/\s+/)[0] || "Your partner";
  const timerOpenToOther = a.audience !== "MOTHER";

  type Out = { userId: string; name: string; title: string; body: string; href: string; inJourney: boolean };
  const out: Out[] = [];
  for (const o of others) {
    const name = o.user.name?.trim().split(/\s+/)[0] || (a.isMother ? "your partner" : her);
    // The one receiving it is the mother herself when her partner pressed.
    const toMother = !a.isMother;
    const title = toMother
      ? kind === "waters"
        ? `${actor} has sent word that your waters have broken.`
        : `${actor} has sent word that you are heading in.`
      : kind === "waters"
        ? `${her}'s waters have broken.`
        : `${her} is heading in.`;
    const toTimer = toMother || timerOpenToOther;
    out.push({
      userId: o.userId,
      name,
      title,
      body: kind === "waters" ? "Sent from the contraction timer." : "On the way now.",
      href: toTimer ? "/health/birth/timer" : "/journey",
      inJourney: true,
    });
  }
  for (const l of links) {
    if (l.doula.userId === a.userId) continue;
    out.push({
      userId: l.doula.userId,
      name: l.doula.displayName.trim() || "your doula",
      title: kind === "waters" ? `${her}'s waters have broken.` : `${her} is heading in.`,
      body: kind === "waters" ? "She chose to share her labour with you." : "On the way now. She chose to share her labour with you.",
      // The family's own page on the doula's side; a doula is not a member
      // of the journey, so it is not wrapped to open one.
      href: `/doula/f/${l.id}?tab=labour`,
      inJourney: false,
    });
  }

  const since = new Date(Date.now() - SAID_WITHIN_MS);
  const sent: string[] = [];
  const already: string[] = [];
  for (const r of out) {
    const said = await prisma.notification
      .findFirst({
        where: { userId: r.userId, type: "labour", title: r.title, createdAt: { gte: since } },
        select: { id: true },
      })
      .catch(() => null);
    if (said) {
      already.push(r.name);
      continue;
    }
    try {
      await notify({
        userId: r.userId,
        type: "labour",
        title: r.title,
        body: r.body,
        href: r.href,
        journeyId: r.inJourney ? a.journeyId : undefined,
      });
      sent.push(r.name);
    } catch {
      // notify does not throw; this is only belt and braces.
    }
  }
  return { ok: true, sent, already };
}

/**
 * "Ask my circle to pray": her choice, from the timer screen, and only hers
 * or her husband's to make. The circle hears that labour has begun and is
 * asked to pray — nothing about how far apart, nothing medical. Once a day.
 */
export async function askCircleToPray(): Promise<Result<{ told: number; already: boolean }>> {
  const a = await access();
  if (!a) return NOPE;
  if (!a.journeyActive) return { ok: false, error: "This journey is no longer asking." };
  const circle = await prisma.membership.findMany({
    where: { journeyId: a.journeyId, role: { notIn: ["MOTHER", "PARTNER"] } },
    select: { userId: true },
  });
  const her = a.motherName.trim().split(/\s+/)[0] || "She";
  const key = `${labourKey(a, new Date())}:circle`;
  let told = 0;
  for (const m of circle) {
    if (!(await onceNotice(m.userId, key))) continue;
    try {
      await notify({
        userId: m.userId,
        type: "labour",
        title: `${her}'s labour has begun. Please pray.`,
        body: "They asked their circle to pray for them now.",
        plain: { title: `${her}'s labour has begun.`, body: "They asked their circle to keep them in mind now." },
        href: "/journey",
        journeyId: a.journeyId,
      });
      told += 1;
    } catch {
      await releaseOnce(m.userId, key);
    }
  }
  return { ok: true, told, already: told === 0 && circle.length > 0 };
}
