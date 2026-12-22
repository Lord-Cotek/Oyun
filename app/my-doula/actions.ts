"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { HOUR, MINUTE, allowAll } from "@/lib/rate-limit";
import { notify } from "@/lib/notify";
import { doulaLine, normaliseDoulaCode, readShareFlags, type ShareFlags } from "@/lib/doula";
import { hashInviteToken } from "@/lib/clinician-invite";
import { lessonVisibleTo } from "@/lib/doula-lessons";
import { PEOPLE_MAX, canTakeSeats } from "@/lib/doula-courses";
import { cleanMessage, messageNotice } from "@/lib/doula-rules";

type Result = { ok: boolean; error?: string };

/**
 * The mother, in the journey she owns. Only she makes, changes or ends a link
 * with a doula — the same rule as sharing with a doctor.
 */
async function mother() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/my-doula");
  const active = await getActiveMembership(session.user.id);
  if (!active || active.role !== "MOTHER") return null;
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { email: true, emailVerified: true, name: true } });
  return {
    userId: session.user.id,
    journeyId: active.journey.id,
    name: u?.name?.trim() || active.journey.owner.name?.trim() || "A mother",
    email: u?.email?.toLowerCase() ?? null,
    confirmed: !!u?.emailVerified,
  };
}

const NOT_HERS = { ok: false as const, error: "Only the mother can choose a doula and what she sees." };

function refresh() {
  revalidatePath("/my-doula");
  revalidatePath("/doula");
}

/** Make or renew the link, with what she chose. One place, so every way in agrees. */
async function link(doulaId: string, journeyId: string, grantedById: string, flags: ShareFlags) {
  return prisma.doulaLink.upsert({
    where: { doulaId_journeyId: { doulaId, journeyId } },
    create: { doulaId, journeyId, grantedById, ...flags },
    update: { ...flags, grantedById, endedAt: null, endedBy: null, createdAt: new Date() },
    select: { id: true },
  });
}

async function tellDoula(doulaUserId: string, motherName: string, linkId: string) {
  await notify({
    userId: doulaUserId,
    type: "doula",
    title: `${motherName} has joined you in Oyun`,
    body: "Her family is now in your list.",
    href: `/doula/f/${linkId}`,
    email: true,
  });
}

/** Look up a doula by the code she gave, to show who it is before agreeing. */
export async function lookUpDoula(raw: string): Promise<{ ok: true; code: string; line: string; name: string } | { ok: false; error: string }> {
  const m = await mother();
  if (!m) return NOT_HERS;
  if (!(await allowAll([[`doula-code:${m.userId}`, 12, 10 * MINUTE], [`doula-code-day:${m.userId}`, 40, 24 * HOUR]]))) {
    return { ok: false, error: "Too many tries just now. Please wait a few minutes and check the code with your doula." };
  }
  const code = normaliseDoulaCode(raw);
  if (!code) return { ok: false, error: "That doesn’t look like a doula code. It starts with D and has seven letters and numbers, like DK7-3PMQ." };
  const d = await prisma.doula.findUnique({ where: { code }, select: { displayName: true, practice: true, area: true, userId: true } });
  if (!d) return { ok: false, error: "No doula has that code. Please check it with her." };
  if (d.userId === m.userId) return { ok: false, error: "That is your own doula code." };
  return { ok: true, code, line: doulaLine(d), name: d.displayName };
}

/** Link with a doula by her code, choosing what to share. */
export async function linkByCode(code: string, input: Record<string, unknown>): Promise<Result> {
  const m = await mother();
  if (!m) return NOT_HERS;
  const c = normaliseDoulaCode(code);
  const d = c ? await prisma.doula.findUnique({ where: { code: c }, select: { id: true, userId: true } }) : null;
  if (!d) return { ok: false, error: "That code is no longer right. Please check it with your doula." };
  if (d.userId === m.userId) return { ok: false, error: "That is your own doula code." };
  const l = await link(d.id, m.journeyId, m.userId, readShareFlags(input));
  await tellDoula(d.userId, m.name, l.id);
  refresh();
  return { ok: true };
}

/**
 * The invitations waiting for this mother, by her confirmed email address.
 * Read by the page; here so the rule is in one place.
 */
async function openInviteFor(inviteId: string | null, token: string | null, email: string | null) {
  const where = token ? { tokenHash: hashInviteToken(token) } : { id: String(inviteId ?? "") };
  const inv = await prisma.doulaInvite.findUnique({ where, include: { doula: true } });
  if (!inv || inv.acceptedAt || inv.cancelledAt || inv.declinedAt || inv.expiresAt <= new Date()) return null;
  if (!email || inv.email !== email) return { wrongEmail: inv.email } as const;
  return inv;
}

/**
 * Accept an invitation — from the email link (token) or from the app
 * (inviteId, which needs a confirmed email: the address is the only thing
 * that says the invitation is hers).
 */
export async function acceptDoulaInvite(input: { inviteId?: string; token?: string }, flags: Record<string, unknown>): Promise<Result> {
  const m = await mother();
  if (!m) return NOT_HERS;
  if (!input.token && !m.confirmed) {
    return { ok: false, error: "Please confirm your email address first, or open the link in the invitation email." };
  }
  const inv = await openInviteFor(input.inviteId ?? null, input.token ?? null, m.email);
  if (!inv) return { ok: false, error: "This invitation is no longer open." };
  if ("wrongEmail" in inv) return { ok: false, error: `This invitation was sent to ${inv.wrongEmail}. Please sign in with that address.` };
  if (inv.doula.userId === m.userId) return { ok: false, error: "This is your own invitation." };
  const l = await link(inv.doula.id, m.journeyId, m.userId, readShareFlags(flags));
  await prisma.doulaInvite.update({ where: { id: inv.id }, data: { acceptedAt: new Date() } });
  // Opening the link from her inbox shows the address is hers.
  if (input.token) await prisma.user.updateMany({ where: { id: m.userId, emailVerified: null }, data: { emailVerified: new Date() } });
  await tellDoula(inv.doula.userId, m.name, l.id);
  refresh();
  return { ok: true };
}

export async function declineDoulaInvite(input: { inviteId?: string; token?: string }): Promise<Result> {
  const m = await mother();
  if (!m) return NOT_HERS;
  const inv = await openInviteFor(input.inviteId ?? null, input.token ?? null, m.email);
  if (!inv || "wrongEmail" in inv) return { ok: false, error: "This invitation is no longer open." };
  const declined = await prisma.doulaInvite.updateMany({
    where: { id: inv.id, declinedAt: null },
    data: { declinedAt: new Date() },
  });
  // Told gently, once, and with nothing about why: it was hers to decide.
  if (declined.count > 0 && inv.doula.userId !== m.userId) {
    await notify({
      userId: inv.doula.userId,
      type: "doula",
      title: `${m.name} won’t be joining you in Oyun for now`,
      body: "Your invitation was declined. Nothing of hers is shared with you.",
      href: "/doula",
    }).catch(() => {});
  }
  refresh();
  return { ok: true };
}

/** Change what a doula may see. Takes effect on her next page. */
export async function changeDoulaSharing(linkId: string, input: Record<string, unknown>): Promise<Result> {
  const m = await mother();
  if (!m) return NOT_HERS;
  const done = await prisma.doulaLink.updateMany({
    where: { id: String(linkId), journeyId: m.journeyId, endedAt: null },
    data: readShareFlags(input),
  });
  refresh();
  return done.count ? { ok: true } : { ok: false, error: "That doula is no longer linked." };
}

/** Stop working with a doula. It ends at once; she is told. */
export async function stopDoula(linkId: string): Promise<Result> {
  const m = await mother();
  if (!m) return NOT_HERS;
  const l = await prisma.doulaLink.findFirst({
    where: { id: String(linkId), journeyId: m.journeyId, endedAt: null },
    select: { id: true, doula: { select: { userId: true } } },
  });
  if (!l) return { ok: false, error: "That doula is no longer linked." };
  await prisma.doulaLink.update({ where: { id: l.id }, data: { endedAt: new Date(), endedBy: "MOTHER" } });
  await notify({
    userId: l.doula.userId,
    type: "doula",
    title: `${m.name} has ended your link in Oyun`,
    body: "Her records are no longer shared with you.",
    href: "/doula",
  });
  refresh();
  return { ok: true };
}

/**
 * A family member's own place in a doula lesson: the link it came through,
 * if this person may see the lesson at all — the mother, or her partner if
 * she let him in and the lesson is for him.
 */
async function lessonForMe(lessonId: string) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/my-doula");
  const active = await getActiveMembership(session.user.id);
  if (!active || (active.role !== "MOTHER" && active.role !== "PARTNER")) return null;
  const send = await prisma.doulaSend.findFirst({
    where: { lessonId: String(lessonId), link: { journeyId: active.journey.id, endedAt: null } },
    select: { linkId: true, link: { select: { partnerSees: true } }, lesson: { select: { id: true, audience: true, checklist: true } } },
  });
  if (!send) return null;
  if (!lessonVisibleTo(send.lesson.audience, active.role, send.link.partnerSees)) return null;
  return { userId: session.user.id, linkId: send.linkId, lesson: send.lesson };
}

/** Mark a lesson done, or not done. For the family: either of them can. */
export async function setLessonDone(lessonId: string, done: boolean): Promise<Result> {
  const me = await lessonForMe(lessonId);
  if (!me) return { ok: false, error: "That lesson is not here for you." };
  await prisma.doulaDone.upsert({
    where: { lessonId_linkId: { lessonId: me.lesson.id, linkId: me.linkId } },
    create: { lessonId: me.lesson.id, linkId: me.linkId, doneAt: done ? new Date() : null, doneById: done ? me.userId : null },
    update: { doneAt: done ? new Date() : null, doneById: done ? me.userId : null },
  });
  revalidatePath("/my-doula");
  revalidatePath(`/my-doula/lesson/${me.lesson.id}`);
  return { ok: true };
}

/** Tick or untick one item on a checklist lesson. Only items the lesson has. */
export async function setLessonCheck(lessonId: string, item: string, on: boolean): Promise<Result> {
  const me = await lessonForMe(lessonId);
  if (!me) return { ok: false, error: "That lesson is not here for you." };
  if (!me.lesson.checklist.includes(item)) return { ok: false, error: "That is not on the list." };
  const row = await prisma.doulaDone.findUnique({ where: { lessonId_linkId: { lessonId: me.lesson.id, linkId: me.linkId } }, select: { checks: true } });
  const now = new Set(row?.checks ?? []);
  if (on) now.add(item);
  else now.delete(item);
  const checks = me.lesson.checklist.filter((x) => now.has(x));
  await prisma.doulaDone.upsert({
    where: { lessonId_linkId: { lessonId: me.lesson.id, linkId: me.linkId } },
    create: { lessonId: me.lesson.id, linkId: me.linkId, checks },
    update: { checks },
  });
  revalidatePath(`/my-doula/lesson/${me.lesson.id}`);
  return { ok: true };
}

/**
 * Answer a class invitation for the family — the mother, or her partner if
 * she let him in and the class is for him. Places are counted in people, and
 * checked inside one transaction so two families cannot take the last place.
 * The doula is told who is coming.
 */
export async function answerClass(classId: string, answer: "YES" | "NO", people = 1): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/my-doula");
  const active = await getActiveMembership(session.user.id);
  if (!active || (active.role !== "MOTHER" && active.role !== "PARTNER")) return { ok: false, error: "That class isn't here for you." };
  if (!(await allowAll([[`doula-rsvp:${session.user.id}`, 60, HOUR]]))) return { ok: false, error: "Please try again later." };
  const want = answer === "YES" ? "YES" : "NO";
  const n = Math.max(1, Math.min(PEOPLE_MAX, Math.round(Number(people) || 1)));
  const seat = await prisma.doulaSeat.findFirst({
    where: { classId: String(classId), link: { journeyId: active.journey.id, endedAt: null } },
    select: {
      id: true,
      linkId: true,
      link: { select: { partnerSees: true, journey: { select: { owner: { select: { name: true } } } } } },
      class: { select: { id: true, title: true, startsAt: true, capacity: true, cancelledAt: true, audience: true, doula: { select: { userId: true } } } },
    },
  });
  if (!seat || !lessonVisibleTo(seat.class.audience, active.role, seat.link.partnerSees)) return { ok: false, error: "That class isn't here for you." };
  if (seat.class.cancelledAt) return { ok: false, error: "That class is cancelled." };
  if (seat.class.startsAt.getTime() < Date.now()) return { ok: false, error: "That class has already started." };
  let full: boolean;
  try {
    full = await prisma.$transaction(
    async (tx) => {
      if (want === "YES") {
        const seats = await tx.doulaSeat.findMany({ where: { classId: seat.class.id, link: { endedAt: null } }, select: { linkId: true, answer: true, people: true } });
        if (!canTakeSeats(seat.class.capacity, seats, seat.linkId, n)) return true;
      }
      await tx.doulaSeat.update({ where: { id: seat.id }, data: { answer: want, people: n, answeredById: session.user!.id, answeredAt: new Date() } });
      return false;
    },
    { isolationLevel: "Serializable" },
  );
  } catch (err) {
    // Two answers at the same moment: one of them is asked to try again.
    if ((err as { code?: string })?.code === "P2034") return { ok: false, error: "Someone answered at the same moment — please try again." };
    throw err;
  }
  if (full) return { ok: false, error: "There aren't enough places left for that many." };
  const family = seat.link.journey.owner.name?.trim().split(/\s+/)[0] || "A family";
  await notify({
    userId: seat.class.doula.userId,
    type: "doula",
    title: want === "YES" ? `${family}'s family is coming` : `${family}'s family can't make it`,
    body: `${seat.class.title}${want === "YES" ? ` · ${n} ${n === 1 ? "person" : "people"}` : ""}`,
    href: `/doula/classes/${seat.class.id}`,
  }).catch(() => {});
  revalidatePath("/my-doula");
  revalidatePath(`/doula/classes/${seat.class.id}`);
  return { ok: true };
}

/**
 * The family's side of a thread with their doula: the mother, or her partner
 * if she let him in. The doula, and the other one of them, are told there is
 * a message — never what it says.
 */
export async function sendFamilyMessage(linkId: string, body: string): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/my-doula");
  const active = await getActiveMembership(session.user.id);
  if (!active || (active.role !== "MOTHER" && active.role !== "PARTNER")) return { ok: false, error: "This conversation isn't yours." };
  const link = await prisma.doulaLink.findFirst({
    where: { id: String(linkId), journeyId: active.journey.id, endedAt: null },
    select: { id: true, partnerSees: true, doula: { select: { userId: true } } },
  });
  if (!link || (active.role === "PARTNER" && !link.partnerSees)) return { ok: false, error: "This conversation isn't yours." };
  if (!(await allowAll([[`family-msg:${session.user.id}`, 20, MINUTE], [`family-msg-h:${session.user.id}`, 200, HOUR]]))) return { ok: false, error: "That is a lot of messages. Please wait a moment." };
  const text = cleanMessage(body);
  if (!text) return { ok: false, error: "Write something first." };
  await prisma.doulaMessage.create({ data: { linkId: link.id, fromId: session.user.id, body: text } });
  await prisma.doulaRead.upsert({ where: { linkId_userId: { linkId: link.id, userId: session.user.id } }, create: { linkId: link.id, userId: session.user.id }, update: { readAt: new Date() } });
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
  const w = messageNotice(me?.name?.trim().split(/\s+/)[0] || "Your family");
  // By email too, if she asked for that: a doula may not have Oyun open, and
  // the notice carries only who wrote, never the words.
  await notify({ userId: link.doula.userId, type: "doula", title: w.title, body: w.body, href: `/doula/f/${link.id}?tab=messages`, email: true }).catch(() => {});
  const other = await prisma.membership.findFirst({
    where: { journeyId: active.journey.id, role: active.role === "MOTHER" ? "PARTNER" : "MOTHER", userId: { not: session.user.id } },
    select: { userId: true },
  });
  if (other && (active.role === "PARTNER" || link.partnerSees)) {
    await notify({ userId: other.userId, type: "doula", title: w.title, body: w.body, href: `/my-doula/messages/${link.id}` }).catch(() => {});
  }
  revalidatePath(`/my-doula/messages/${link.id}`);
  revalidatePath(`/doula/f/${link.id}`);
  revalidatePath("/my-doula");
  return { ok: true };
}
