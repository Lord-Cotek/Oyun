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
  await prisma.doulaInvite.update({ where: { id: inv.id }, data: { declinedAt: new Date() } });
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
