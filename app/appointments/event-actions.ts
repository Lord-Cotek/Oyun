"use server";

import {
  LINKS_MAX,
  LINK_LABEL_MAX,
  LINK_META,
  THANK_YOU_MAX,
  cleanUrl,
  toLinkKind,
} from "@/lib/invite-links";
import { dayPath } from "@/lib/open-item";
import { redirect } from "next/navigation";
import { PLANNERS_MAX, maySee } from "@/lib/surprise";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { notify } from "@/lib/notify";
import { isHousehold, HOUSEHOLD_ROLES } from "@/lib/roles";
import { sendGuestAfterEmails, sendGuestDayEmail, sendGuestThankYouEmails, sendInvitationEmail } from "@/lib/email";
import { toEventKind } from "@/lib/events-db";
import { checkCoverUrl } from "@/lib/cover-url";
import { newSlug, inviteUrl } from "@/lib/invitations-db";
import {
  HOST_NAME_MAX,
  MESSAGE_MAX,
  MAX_OPTIONS,
  MIN_OPTIONS,
  whenWords,
  parseAddresses,
  EMAIL_BATCH_MAX,
  EMAIL_TOTAL_MAX,
  inviteState,
} from "@/lib/invitations";

type Result = { ok: true } | { ok: false; error: string };

const TITLE_MAX = 120;
const TEXT_MAX = 2000;
const WHERE_MAX = 200;

/**
 * A day she has written down — a class, a shower, friends coming round.
 *
 * Same rule as the rest of the appointment book: this is the household's, the
 * mother and the one beside her. The circle who pray for her are not shown her
 * diary; a gathering reaches them through the invitation link, which is a
 * thing she hands out on purpose.
 */
async function requireHouse() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/appointments");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  if (!isHousehold(active.role)) return null;
  return { userId: session.user.id, journeyId: active.journey.id };
}

/**
 * Read a day and its hours from the form.
 *
 * The hour is stored as written, as UTC. A shower at 14:00 means two in the
 * afternoon where she lives — not two o'clock somewhere else, shifted.
 */
function readWhen(
  formData: FormData,
): { at: Date; hasTime: boolean; endsAt: Date | null } | null {
  const date = String(formData.get("date") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = String(formData.get("time") ?? "").trim();
  const hasTime = /^\d{2}:\d{2}$/.test(time);
  const at = new Date(`${date}T${hasTime ? time : "09:00"}:00.000Z`);
  if (Number.isNaN(at.getTime())) return null;

  // An end without a start is meaningless, and an end before its start is a
  // typo. In both cases the honest answer is no end rather than a wrong one,
  // because a wrong end goes straight onto a guest's own calendar.
  let endsAt: Date | null = null;
  const end = String(formData.get("endTime") ?? "").trim();
  if (hasTime && /^\d{2}:\d{2}$/.test(end)) {
    const e = new Date(`${date}T${end}:00.000Z`);
    if (!Number.isNaN(e.getTime()) && e.getTime() > at.getTime()) endsAt = e;
  }
  return { at, hasTime, endsAt };
}

function readEvent(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const where = String(formData.get("where") ?? "").trim() || null;
  const note = String(formData.get("note") ?? "").trim() || null;
  return {
    title: title.slice(0, TITLE_MAX),
    kind: toEventKind(String(formData.get("kind") ?? "")),
    where: where ? where.slice(0, WHERE_MAX) : null,
    note: note ? note.slice(0, TEXT_MAX) : null,
    surprise: formData.get("surprise") === "on",
  };
}

/**
 * Tell the rest of the house that a day changed — never the one who changed
 * it, and never anyone a surprise is being kept from. The same test as
 * reading the day (lib/surprise.ts), asked of each of them before they hear.
 */
async function tellTheHouse(
  journeyId: string,
  actorId: string,
  event: { surprise: boolean; at: Date; createdById: string; planners?: { userId: string }[] },
  title: (who: string) => string,
  href: string,
) {
  try {
    const [others, me] = await Promise.all([
      prisma.membership.findMany({
        where: { journeyId, userId: { not: actorId }, role: { in: HOUSEHOLD_ROLES } },
        select: { userId: true },
      }),
      prisma.user.findUnique({ where: { id: actorId }, select: { name: true } }),
    ]);
    const who = me?.name?.trim().split(/\s+/)[0] || "Someone";
    await Promise.allSettled(
      others
        .filter((m) => maySee(event, m.userId))
        .map((m) =>
          notify({
            userId: m.userId,
            type: "appointment",
            title: title(who),
            href,
            journeyId,
          }),
        ),
    );
  } catch {
    // The diary is changed whether or not anyone could be told.
  }
}

export async function addEvent(formData: FormData): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  const when = readWhen(formData);
  if (!when) return { ok: false, error: "Choose a day." };
  const e = readEvent(formData);
  if (!e.title) return { ok: false, error: "Give the day a name." };

  const event = await prisma.journeyEvent.create({
    data: { journeyId: who.journeyId, createdById: who.userId, ...e, ...when },
    select: { id: true, title: true },
  });

  // A surprise tells nobody. The notification is the loudest way this could
  // have leaked — "A day went in the diary: her shower" reaching her is the
  // end of it before anything else has a chance.
  if (e.surprise) {
    revalidatePath("/appointments");
    revalidatePath("/journey");
    return { ok: true };
  }

  // Tell the other one quietly — never the person who just wrote it.
  const others = await prisma.membership.findMany({
    where: {
      journeyId: who.journeyId,
      userId: { not: who.userId },
      role: { in: HOUSEHOLD_ROLES },
    },
    select: { userId: true },
  });
  for (const m of others) {
    await notify({
      userId: m.userId,
      type: "appointment",
      title: `A day went in the diary: ${event.title}`,
      href: dayPath(event.id),
      journeyId: who.journeyId,
    }).catch(() => {});
  }

  revalidatePath("/appointments");
  revalidatePath("/journey");
  return { ok: true };
}

export async function editEvent(formData: FormData): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  const id = String(formData.get("id") ?? "");
  const when = readWhen(formData);
  if (!when) return { ok: false, error: "Choose a day." };
  const e = readEvent(formData);
  if (!e.title) return { ok: false, error: "Give the day a name." };

  const existing = await prisma.journeyEvent.findFirst({
    where: { id, journeyId: who.journeyId },
    select: {
      at: true,
      surprise: true,
      createdById: true,
      planners: { select: { userId: true } },
    },
  });
  if (!existing) return { ok: false, error: "That day is no longer here." };
  // A surprise somebody is not in on is not theirs to change. They cannot see
  // it, so this is not the lock — it is the bolt behind the lock.
  if (!maySee(existing, who.userId)) {
    return { ok: false, error: "That day is no longer here." };
  }
  const moved = existing.at.getTime() !== when.at.getTime();

  await prisma.journeyEvent.updateMany({
    where: { id, journeyId: who.journeyId },
    data: { ...e, ...when },
  });

  if (moved) {
    await clearGuestLedger(id);
    await tellGuestsItMoved(id, e.title, when, e.where);
    // The house too, as it stands now: a day just made a surprise is kept
    // from the one it is for from this moment.
    await tellTheHouse(
      who.journeyId,
      who.userId,
      { ...existing, surprise: e.surprise, at: when.at },
      (name) => `${name} moved ${e.title} to ${whenWords(when.at, when.hasTime, when.endsAt)}.`,
      dayPath(id),
    );
  }

  revalidatePath("/appointments");
  revalidatePath("/journey");
  return { ok: true };
}

export async function removeEvent(formData: FormData) {
  const who = await requireHouse();
  if (!who) return;
  const id = String(formData.get("id") ?? "");

  // The same bolt as editing: somebody else's surprise is not theirs to call
  // off, and calling it off writes to every guest.
  const standing = await prisma.journeyEvent.findFirst({
    where: { id, journeyId: who.journeyId },
    select: {
      title: true,
      at: true,
      surprise: true,
      createdById: true,
      planners: { select: { userId: true } },
    },
  });
  if (!standing || !maySee(standing, who.userId)) return;

  // Before it goes, and while the guests are still readable: somebody who has
  // said they are coming must not find out by arriving. Deleting the event
  // cascades the invitation and every reply away with it.
  await tellGuestsItIsOff(id, who.journeyId);
  await clearGuestLedger(id);
  const gone = await prisma.journeyEvent.deleteMany({ where: { id, journeyId: who.journeyId } });

  // Only when this press is the one that removed it — a second tap finds
  // nothing to delete and says nothing.
  if (gone.count > 0) {
    await tellTheHouse(
      who.journeyId,
      who.userId,
      standing,
      (name) => `${name} took ${standing.title} out of the diary.`,
      "/appointments",
    );
  }

  revalidatePath("/appointments");
  revalidatePath("/journey");
}

// ── Invitations ───────────────────────────────────────────────────────────

function readInviteSettings(formData: FormData) {
  const hostName = String(formData.get("hostName") ?? "").trim();
  const message = String(formData.get("message") ?? "").trim() || null;
  const capRaw = String(formData.get("capacity") ?? "").trim();
  const cap = capRaw ? Number.parseInt(capRaw, 10) : NaN;
  const by = String(formData.get("repliesBy") ?? "").trim();
  return {
    hostName: hostName.slice(0, HOST_NAME_MAX),
    message: message ? message.slice(0, MESSAGE_MAX) : null,
    showGuestList: formData.get("showGuestList") === "on",
    allowPlusOnes: formData.get("allowPlusOnes") === "on",
    // A cap of nothing and a cap of zero are different mistakes; both mean
    // "don't cap it", because a gathering nobody may come to is not one.
    capacity: Number.isFinite(cap) && cap > 0 ? Math.min(cap, 2000) : null,
    repliesBy: /^\d{4}-\d{2}-\d{2}$/.test(by)
      ? new Date(`${by}T23:59:59.000Z`)
      : null,
  };
}

/**
 * Turn a day into an invitation, or save changes to one.
 *
 * The slug is made once and never changes, so a link already in somebody's
 * WhatsApp keeps working when the wording is edited. Killing a link is a
 * separate, deliberate act — see `revokeInvitation`.
 */
/**
 * Send the invitation to an address, rather than handing over a link.
 *
 * ── The address is never written down ────────────────────────────────────
 * Read from the form, used for one send, and gone when this function
 * returns. Nothing about it reaches a row, a log line or an error message.
 * What the invitation keeps is a count and a date — see the comment on
 * Invitation.emailsSentCount, and lib/invitations for why.
 *
 * ── The caps, and why they are checked here ──────────────────────────────
 * This is an endpoint that will email whoever it is told to. The household
 * gate above stops a stranger reaching it, but it does not stop a member of
 * one household from pasting a list of two thousand addresses into it, so
 * the batch and the lifetime total are both enforced on the server. The
 * form limits the same things; the form is a courtesy and this is the rule.
 *
 * ── Sent one at a time, on purpose ───────────────────────────────────────
 * Not one message with twenty people in the To line. A guest list is the
 * host's business and not every guest's: at a shower half the room may not
 * know each other, and an address disclosed to strangers cannot be taken
 * back. One send each also means one failure does not lose the rest.
 */
export async function emailInvitation(
  formData: FormData,
): Promise<{ ok: true; sent: number; failed: number } | { ok: false; error: string }> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };

  const eventId = String(formData.get("eventId") ?? "");
  const event = await prisma.journeyEvent.findFirst({
    where: { id: eventId, journeyId: who.journeyId },
    select: {
      id: true,
      title: true,
      at: true,
      endsAt: true,
      hasTime: true,
      where: true,
      invitation: {
        select: {
          id: true,
          slug: true,
          hostName: true,
          message: true,
          revokedAt: true,
          closedAt: true,
          emailsSentCount: true,
        },
      },
    },
  });
  if (!event) return { ok: false, error: "That day is no longer here." };

  const inv = event.invitation;
  if (!inv) return { ok: false, error: "Make the link first." };
  if (inv.revokedAt) {
    return { ok: false, error: "That link has been switched off." };
  }

  const { ok: addresses, bad } = parseAddresses(
    String(formData.get("addresses") ?? ""),
  );
  if (addresses.length === 0) {
    return {
      ok: false,
      error: bad.length
        ? `That does not look like an email address: ${bad.slice(0, 3).join(", ")}`
        : "Write an email address to send it to.",
    };
  }
  if (bad.length) {
    return {
      ok: false,
      error: `Check this before sending: ${bad.slice(0, 3).join(", ")}`,
    };
  }
  if (addresses.length > EMAIL_BATCH_MAX) {
    return {
      ok: false,
      error: `${EMAIL_BATCH_MAX} at a time is the most — send the rest after.`,
    };
  }
  if (inv.emailsSentCount + addresses.length > EMAIL_TOTAL_MAX) {
    return {
      ok: false,
      error: `This invitation has reached ${EMAIL_TOTAL_MAX} emails. Share the link instead.`,
    };
  }

  const when = whenWords(event.at, event.hasTime, event.endsAt);
  const url = inviteUrl(inv.slug);

  let sent = 0;
  for (const to of addresses) {
    const went = await sendInvitationEmail({
      to,
      title: event.title,
      when,
      where: event.where,
      hostName: inv.hostName,
      message: inv.message,
      url,
    });
    if (went) sent += 1;
  }

  if (sent > 0) {
    await prisma.invitation.update({
      where: { id: inv.id },
      data: {
        emailsSentCount: { increment: sent },
        emailsSentAt: new Date(),
      },
    });
  }

  revalidatePath("/appointments");
  return { ok: true, sent, failed: addresses.length - sent };
}

export async function saveInvitation(formData: FormData): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  const eventId = String(formData.get("eventId") ?? "");
  const event = await prisma.journeyEvent.findFirst({
    where: { id: eventId, journeyId: who.journeyId },
    select: { id: true },
  });
  if (!event) return { ok: false, error: "That day is no longer here." };

  const s = readInviteSettings(formData);
  if (!s.hostName) return { ok: false, error: "Say who the invitation is from." };

  await prisma.invitation.upsert({
    where: { eventId },
    // A dead link stays dead: only `revokeInvitation` sets that field, and
    // only `restoreInvitation` clears it.
    update: s,
    create: { eventId, slug: newSlug(), ...s },
  });

  revalidatePath("/appointments");
  return { ok: true };
}

/**
 * The photograph at the top of an invitation.
 *
 * Null takes it off again, which is why checkCoverUrl answers with three
 * things rather than two — see lib/cover-url.ts, which also explains why a
 * URL from our own picker is checked at all.
 *
 * Scoped by `event: { journeyId }` like every other invitation action here,
 * so an eventId belonging to another family changes nothing and says so.
 */
export async function setInvitationCover(
  eventId: string,
  url: string | null,
): Promise<{ ok: boolean }> {
  const who = await requireHouse();
  if (!who) return { ok: false };

  const value = await checkCoverUrl(url, who.journeyId);
  if (value === false) return { ok: false };

  const n = await prisma.invitation.updateMany({
    where: { eventId, event: { journeyId: who.journeyId } },
    data: { coverUrl: value },
  });
  if (n.count === 0) return { ok: false };
  revalidatePath("/appointments");
  return { ok: true };
}

// ── The useful links ──────────────────────────────────────────────────────
//
// Directions, the registry, what to bring. Every one of these is scoped by
// `invitation: { event: { journeyId } }`, like everything else in this file,
// so an id belonging to another family changes nothing and says so.

/** Add one. Refused past LINKS_MAX, and for anything that is not a web link. */
export async function addInviteLink(
  eventId: string,
  formData: FormData,
): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can change this." };

  const invitation = await prisma.invitation.findFirst({
    where: { eventId, event: { journeyId: who.journeyId } },
    select: { id: true, _count: { select: { links: true } } },
  });
  if (!invitation) return { ok: false, error: "That invitation is not here." };
  if (invitation._count.links >= LINKS_MAX) {
    return { ok: false, error: `That is ${LINKS_MAX} links — the most one invitation holds.` };
  }

  const kind = toLinkKind(formData.get("kind"));
  const url = cleanUrl(formData.get("url"));
  if (!url) {
    return {
      ok: false,
      error: "That does not look like a web link. Paste the whole address — it usually starts https://",
    };
  }
  const typed = String(formData.get("label") ?? "").replace(/\s+/g, " ").trim();
  const label = typed.slice(0, LINK_LABEL_MAX) || LINK_META[kind].label;
  if (!label) return { ok: false, error: "Give it a name, so a guest knows what it is." };

  const last = await prisma.invitationLink.findFirst({
    where: { invitationId: invitation.id },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  await prisma.invitationLink.create({
    data: {
      invitationId: invitation.id,
      kind,
      label,
      url,
      position: (last?.position ?? -1) + 1,
    },
  });
  revalidatePath("/appointments");
  return { ok: true };
}

export async function removeInviteLink(linkId: string): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can change this." };
  const n = await prisma.invitationLink.deleteMany({
    where: { id: linkId, invitation: { event: { journeyId: who.journeyId } } },
  });
  if (n.count === 0) return { ok: false, error: "That link is not here." };
  revalidatePath("/appointments");
  return { ok: true };
}

/**
 * Move one up or down. Directions usually belong first — it is the one a
 * guest needs on the day — but that is the host's call, not ours.
 */
export async function moveInviteLink(
  linkId: string,
  dir: "up" | "down",
): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can change this." };
  const link = await prisma.invitationLink.findFirst({
    where: { id: linkId, invitation: { event: { journeyId: who.journeyId } } },
    select: { id: true, invitationId: true },
  });
  if (!link) return { ok: false, error: "That link is not here." };

  const all = await prisma.invitationLink.findMany({
    where: { invitationId: link.invitationId },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  const at = all.findIndex((l) => l.id === linkId);
  const to = dir === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= all.length) return { ok: true };
  const order = all.map((l) => l.id);
  [order[at], order[to]] = [order[to], order[at]];

  // Renumbered whole rather than swapped, so two rows that ever shared a
  // position cannot leave the order ambiguous.
  await prisma.$transaction(
    order.map((id, position) =>
      prisma.invitationLink.update({ where: { id }, data: { position } }),
    ),
  );
  revalidatePath("/appointments");
  return { ok: true };
}

/** The host's own word to somebody who has just said yes. Empty clears it. */
export async function saveThankYou(
  eventId: string,
  text: string,
): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can change this." };
  const value = text.trim().slice(0, THANK_YOU_MAX) || null;
  const n = await prisma.invitation.updateMany({
    where: { eventId, event: { journeyId: who.journeyId } },
    data: { thankYou: value },
  });
  if (n.count === 0) return { ok: false, error: "That invitation is not here." };
  revalidatePath("/appointments");
  return { ok: true };
}

/**
 * Email the host's thank-you — the date, the place, the useful links — to
 * every guest who said yes or maybe and left an address, and has not been
 * sent it yet.
 *
 * ── Once each, even if the button is pressed twice ───────────────────────
 * The guests are claimed before anything is sent: their `thankedAt` is
 * stamped with this call's own moment, and only the rows carrying that exact
 * stamp are emailed. Two presses at once cannot both claim the same guest,
 * so nobody gets it twice. Anyone the provider refuses is un-stamped again,
 * so the next press tries them rather than silently skipping them.
 *
 * The host is told numbers and never addresses — see getHostInvitations.
 */
export async function emailThankYou(
  eventId: string,
): Promise<{ ok: true; sent: number; failed: number } | { ok: false; error: string }> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can send this." };

  const inv = await prisma.invitation.findFirst({
    where: { eventId, event: { journeyId: who.journeyId } },
    select: {
      id: true,
      slug: true,
      hostName: true,
      thankYou: true,
      closedAt: true,
      revokedAt: true,
      repliesBy: true,
      settledAt: true,
      _count: { select: { options: true } },
      links: {
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: { kind: true, label: true, url: true },
      },
      event: {
        select: { title: true, at: true, hasTime: true, endsAt: true, where: true, cancelledAt: true },
      },
    },
  });
  if (!inv) return { ok: false, error: "That invitation is not here." };
  if (inv.revokedAt) return { ok: false, error: "That link has been switched off." };
  if (inv.event.cancelledAt) return { ok: false, error: "This day has been called off." };
  if (inv._count.options > 0 && !inv.settledAt) {
    return { ok: false, error: "Settle the day first — there is no date to thank them for yet." };
  }
  if (inviteState(inv, inv.event.at, inv.event.endsAt) === "past") {
    return { ok: false, error: "The day has been. This one is for before it." };
  }

  const stamp = new Date();
  await prisma.invitationReply.updateMany({
    where: {
      invitationId: inv.id,
      answer: { in: ["YES", "MAYBE"] },
      email: { not: null },
      thankedAt: null,
    },
    data: { thankedAt: stamp },
  });
  const claimed = await prisma.invitationReply.findMany({
    where: { invitationId: inv.id, thankedAt: stamp },
    select: { id: true, name: true, email: true, answer: true },
  });
  if (claimed.length === 0) {
    return { ok: false, error: "Everybody who left an email has already had it." };
  }

  // One email per address, even if the same person replied twice.
  const byAddress = new Map<string, { email: string; name: string; answer: string }>();
  for (const r of claimed) {
    const key = r.email!.trim().toLowerCase();
    if (!byAddress.has(key)) byAddress.set(key, { email: r.email!.trim(), name: r.name, answer: r.answer });
  }

  const accepted = await sendGuestThankYouEmails({
    guests: [...byAddress.values()],
    title: inv.event.title,
    when: whenWords(inv.event.at, inv.event.hasTime, inv.event.endsAt),
    where: inv.event.where,
    hostName: inv.hostName,
    note: inv.thankYou,
    links: inv.links,
    url: inviteUrl(inv.slug),
  });
  const went = new Set(accepted.map((a) => a.trim().toLowerCase()));
  const refused = claimed.filter((r) => !went.has(r.email!.trim().toLowerCase())).map((r) => r.id);
  if (refused.length > 0) {
    await prisma.invitationReply.updateMany({
      where: { id: { in: refused }, thankedAt: stamp },
      data: { thankedAt: null },
    });
  }

  revalidatePath("/appointments");
  if (went.size === 0) {
    return { ok: false, error: "The emails could not be sent just now. Nobody was marked as sent — try again in a while." };
  }
  // Counted in guests, like everything the host is shown — two replies that
  // share one address are two guests, even though one email reached both.
  return { ok: true, sent: claimed.length - refused.length, failed: refused.length };
}

// ── After the day ─────────────────────────────────────────────────────────
//
// Photographs from the day and a thank-you for coming, shown on the
// invitation once the day is over, and emailed once to the guests who said
// yes, left an address and agreed to it. Scoped like everything above.

const AFTER_PHOTOS_MAX = 12;
const AFTER_NOTE_MAX = 600;

export async function addAfterPhoto(eventId: string, url: string | null): Promise<{ ok: boolean }> {
  const who = await requireHouse();
  if (!who) return { ok: false };
  // The same rule as the cover: this app's own storage, or a picture already
  // in this family. A foreign URL on a page sent to guests is a beacon.
  const value = await checkCoverUrl(url, who.journeyId);
  if (!value) return { ok: false };
  const inv = await prisma.invitation.findFirst({
    where: { eventId, event: { journeyId: who.journeyId } },
    select: { id: true, afterPhotos: true },
  });
  if (!inv) return { ok: false };
  if (inv.afterPhotos.includes(value)) return { ok: true };
  if (inv.afterPhotos.length >= AFTER_PHOTOS_MAX) return { ok: false };
  await prisma.invitation.update({
    where: { id: inv.id },
    data: { afterPhotos: [...inv.afterPhotos, value] },
  });
  revalidatePath("/appointments");
  return { ok: true };
}

export async function removeAfterPhoto(eventId: string, url: string): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can change this." };
  const inv = await prisma.invitation.findFirst({
    where: { eventId, event: { journeyId: who.journeyId } },
    select: { id: true, afterPhotos: true },
  });
  if (!inv) return { ok: false, error: "That invitation is not here." };
  await prisma.invitation.update({
    where: { id: inv.id },
    data: { afterPhotos: inv.afterPhotos.filter((u) => u !== url) },
  });
  revalidatePath("/appointments");
  return { ok: true };
}

export async function saveAfterNote(eventId: string, text: string): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can change this." };
  const n = await prisma.invitation.updateMany({
    where: { eventId, event: { journeyId: who.journeyId } },
    data: { afterNote: text.trim().slice(0, AFTER_NOTE_MAX) || null },
  });
  if (n.count === 0) return { ok: false, error: "That invitation is not here." };
  revalidatePath("/appointments");
  return { ok: true };
}

/**
 * Email the thank-you for coming — once each, to the guests who said yes,
 * left an address, and replied on a form that promised it. Claimed before
 * sending, exactly as emailThankYou is, so a double tap sends nothing twice.
 */
export async function emailAfterThanks(
  eventId: string,
): Promise<{ ok: true; sent: number; failed: number } | { ok: false; error: string }> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "Only the two of you can send this." };
  const inv = await prisma.invitation.findFirst({
    where: { eventId, event: { journeyId: who.journeyId } },
    select: {
      id: true,
      slug: true,
      hostName: true,
      revokedAt: true,
      closedAt: true,
      repliesBy: true,
      afterNote: true,
      afterPhotos: true,
      event: { select: { title: true, at: true, endsAt: true, cancelledAt: true } },
    },
  });
  if (!inv) return { ok: false, error: "That invitation is not here." };
  if (inv.revokedAt) return { ok: false, error: "That link has been switched off." };
  if (inv.event.cancelledAt) return { ok: false, error: "This day was called off." };
  if (inviteState(inv, inv.event.at, inv.event.endsAt) !== "past") {
    return { ok: false, error: "This is for after the day." };
  }
  if (!inv.afterNote?.trim() && inv.afterPhotos.length === 0) {
    return { ok: false, error: "Add a word or a photo first — that is what they will be sent." };
  }

  const stamp = new Date();
  await prisma.invitationReply.updateMany({
    where: {
      invitationId: inv.id,
      answer: "YES",
      email: { not: null },
      afterConsent: true,
      afterThankedAt: null,
    },
    data: { afterThankedAt: stamp },
  });
  const claimed = await prisma.invitationReply.findMany({
    where: { invitationId: inv.id, afterThankedAt: stamp },
    select: { id: true, name: true, email: true },
  });
  if (claimed.length === 0) {
    return { ok: false, error: "Everybody who can be emailed has already had it." };
  }
  const byAddress = new Map<string, { email: string; name: string }>();
  for (const r of claimed) {
    const key = r.email!.trim().toLowerCase();
    if (!byAddress.has(key)) byAddress.set(key, { email: r.email!.trim(), name: r.name });
  }
  const accepted = await sendGuestAfterEmails({
    guests: [...byAddress.values()],
    title: inv.event.title,
    hostName: inv.hostName,
    note: inv.afterNote,
    photos: inv.afterPhotos,
    url: inviteUrl(inv.slug),
  });
  const went = new Set(accepted.map((a) => a.trim().toLowerCase()));
  const refused = claimed.filter((r) => !went.has(r.email!.trim().toLowerCase())).map((r) => r.id);
  if (refused.length > 0) {
    await prisma.invitationReply.updateMany({
      where: { id: { in: refused }, afterThankedAt: stamp },
      data: { afterThankedAt: null },
    });
  }
  revalidatePath("/appointments");
  if (went.size === 0) {
    return { ok: false, error: "The emails could not be sent just now. Nobody was marked as sent — try again in a while." };
  }
  return { ok: true, sent: claimed.length - refused.length, failed: refused.length };
}

export async function setInvitationClosed(
  eventId: string,
  closed: boolean,
): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  const n = await prisma.invitation.updateMany({
    where: { eventId, event: { journeyId: who.journeyId } },
    data: { closedAt: closed ? new Date() : null },
  });
  if (n.count === 0) return { ok: false, error: "That invitation is gone." };
  revalidatePath("/appointments");
  return { ok: true };
}

/**
 * Kill the link. The row survives, so the replies survive with it: revoking by
 * accident on the morning of a shower has not lost the list of who was coming.
 */
export async function revokeInvitation(eventId: string): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  await prisma.invitation.updateMany({
    where: { eventId, event: { journeyId: who.journeyId } },
    data: { revokedAt: new Date() },
  });
  revalidatePath("/appointments");
  return { ok: true };
}

export async function restoreInvitation(eventId: string): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  await prisma.invitation.updateMany({
    where: { eventId, event: { journeyId: who.journeyId } },
    data: { revokedAt: null },
  });
  revalidatePath("/appointments");
  return { ok: true };
}

/** Take somebody off the list — for a duplicate, not for disagreeing. */
export async function removeReply(replyId: string): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  await prisma.invitationReply.deleteMany({
    where: { id: replyId, invitation: { event: { journeyId: who.journeyId } } },
  });
  revalidatePath("/appointments");
  return { ok: true };
}

// ── "Which day suits?" ────────────────────────────────────────────────────

function readOptions(formData: FormData): { at: Date; hasTime: boolean }[] {
  const dates = formData.getAll("optionDate").map(String);
  const times = formData.getAll("optionTime").map(String);
  const out: { at: Date; hasTime: boolean }[] = [];
  const seen = new Set<string>();
  for (const [i, d] of dates.entries()) {
    const date = d.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const t = (times[i] ?? "").trim();
    const hasTime = /^\d{2}:\d{2}$/.test(t);
    const at = new Date(`${date}T${hasTime ? t : "09:00"}:00.000Z`);
    if (Number.isNaN(at.getTime())) continue;
    // The same day offered twice is a slip, not a choice, and it splits the
    // vote between two rows that mean the same thing.
    const key = at.toISOString();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ at, hasTime });
    if (out.length >= MAX_OPTIONS) break;
  }
  return out;
}

export async function askWhichDay(formData: FormData): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  const eventId = String(formData.get("eventId") ?? "");
  const invitation = await prisma.invitation.findFirst({
    where: { eventId, event: { journeyId: who.journeyId } },
    select: { id: true, settledAt: true },
  });
  if (!invitation) return { ok: false, error: "Make the invitation first." };
  if (invitation.settledAt) return { ok: false, error: "This day is already settled." };

  const options = readOptions(formData);
  if (options.length < MIN_OPTIONS) {
    return {
      ok: false,
      error: `Offer at least ${MIN_OPTIONS} days — one day is not a question.`,
    };
  }

  /**
   * Changing the days after people have answered throws their answers away,
   * because a tick is against a particular day and there is no honest way to
   * move it to a different one. Better to say so than to quietly lose six
   * people's replies.
   */
  const existingVotes = await prisma.invitationVote.count({
    where: { option: { invitationId: invitation.id } },
  });
  if (existingVotes > 0) {
    const current = await prisma.invitationOption.findMany({
      where: { invitationId: invitation.id },
      select: { at: true, hasTime: true },
      orderBy: { at: "asc" },
    });
    const same =
      current.length === options.length &&
      current.every(
        (c, i) =>
          c.at.getTime() === options[i].at.getTime() &&
          c.hasTime === options[i].hasTime,
      );
    if (!same) {
      return {
        ok: false,
        error:
          "People have already answered these days. Settle on one, or switch the link off and start again — changing the days now would throw their answers away.",
      };
    }
  }

  await prisma.$transaction([
    prisma.invitationOption.deleteMany({ where: { invitationId: invitation.id } }),
    prisma.invitationOption.createMany({
      data: options.map((o) => ({ invitationId: invitation.id, ...o })),
    }),
    // The diary needs a day to hang it on; the earliest offered is the honest
    // placeholder, and nothing on the page calls it settled.
    prisma.journeyEvent.update({
      where: { id: eventId },
      data: { at: options[0].at, hasTime: options[0].hasTime, endsAt: null },
    }),
  ]);

  revalidatePath("/appointments");
  return { ok: true };
}

/**
 * Settle on a day. This is the moment the question becomes an invitation.
 *
 * Everyone who ticked the chosen day keeps their yes. Everyone who did not
 * becomes a no — not to overrule them, but because that is precisely what they
 * said: this day does not suit. They are told, and can still change it.
 */
export async function settleOnDay(optionId: string): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };

  const option = await prisma.invitationOption.findFirst({
    where: { id: optionId, invitation: { event: { journeyId: who.journeyId } } },
    select: {
      id: true,
      at: true,
      hasTime: true,
      endsAt: true,
      invitation: {
        select: {
          id: true,
          slug: true,
          hostName: true,
          eventId: true,
          revokedAt: true,
          settledAt: true,
          event: {
            select: {
              title: true,
              where: true,
              surprise: true,
              createdById: true,
              planners: { select: { userId: true } },
            },
          },
          replies: { select: { id: true, name: true, email: true } },
        },
      },
      votes: { select: { replyId: true } },
    },
  });
  if (!option) return { ok: false, error: "That day is no longer on offer." };

  const inv = option.invitation;
  const canCome = new Set(option.votes.map((v) => v.replyId));

  await prisma.$transaction([
    prisma.journeyEvent.update({
      where: { id: inv.eventId },
      data: { at: option.at, hasTime: option.hasTime, endsAt: option.endsAt },
    }),
    prisma.invitation.update({
      where: { id: inv.id },
      data: { settledAt: new Date() },
    }),
    prisma.invitationReply.updateMany({
      where: { invitationId: inv.id, id: { in: [...canCome] } },
      data: { answer: "YES" },
    }),
    prisma.invitationReply.updateMany({
      where: { invitationId: inv.id, id: { notIn: [...canCome] } },
      data: { answer: "NO" },
    }),
    // A day that was still a question has never been announced, and a stamp
    // from the placeholder date must not suppress the real one.
    prisma.invitation.update({
      where: { id: inv.id },
      data: {
        remindedDayBeforeAt: null,
        remindedMorningAt: null,
        hostDigestAt: null,
      },
    }),
  ]);

  if (!inv.revokedAt) {
    const when = whenWords(option.at, option.hasTime, option.endsAt);
    for (const r of inv.replies) {
      if (!r.email) continue;
      try {
        await sendGuestDayEmail({
          to: r.email,
          name: r.name,
          lead: "The day is settled",
          title: inv.event.title,
          when,
          where: inv.event.where,
          hostName: inv.hostName,
          url: inviteUrl(inv.slug),
          note: canCome.has(r.id)
            ? "You said this one worked, so you are down as coming."
            : "You had said this day did not suit, so you are down as not coming. If that has changed, the invitation still takes a change.",
        });
      } catch {
        // One address that will not take must not stop the rest being told.
      }
    }
  }

  // The house hears it once — settling the same day twice is not news.
  if (!inv.settledAt) {
    await tellTheHouse(
      who.journeyId,
      who.userId,
      { ...inv.event, at: option.at },
      () => `${inv.event.title} is settled: ${whenWords(option.at, option.hasTime, option.endsAt)}.`,
      dayPath(inv.eventId),
    );
  }

  revalidatePath("/appointments");
  revalidatePath(`/i/${inv.slug}`);
  return { ok: true };
}

// ── Telling the guests when something changes ─────────────────────────────

/**
 * Forget that this invitation has been reminded about.
 *
 * Called when the day moves. The stamps say "we have already told them about
 * this day" — and once the day is a different day, that is no longer true.
 * Leaving them set is how a move silently swallows everybody's "tomorrow".
 */
async function clearGuestLedger(eventId: string) {
  await prisma.invitation.updateMany({
    where: { eventId },
    data: {
      remindedDayBeforeAt: null,
      remindedMorningAt: null,
      hostDigestAt: null,
    },
  });
}

/**
 * The day moved, and people are planning to turn up.
 *
 * This is the one place an invitation can do real harm: a dozen people arrive
 * somewhere on the wrong afternoon because the app quietly knew and did not
 * say. Anybody who left an address is told at once — not on the next nightly
 * run, because the whole point is that they might be about to leave.
 */
async function tellGuestsItMoved(
  eventId: string,
  title: string,
  when: { at: Date; hasTime: boolean; endsAt: Date | null },
  where: string | null,
) {
  try {
    const inv = await prisma.invitation.findUnique({
      where: { eventId },
      select: {
        slug: true,
        hostName: true,
        revokedAt: true,
        replies: {
          where: { answer: { in: ["YES", "MAYBE"] }, email: { not: null } },
          select: { name: true, email: true },
        },
      },
    });
    if (!inv || inv.revokedAt || inv.replies.length === 0) return;
    const words = whenWords(when.at, when.hasTime, when.endsAt);
    for (const r of inv.replies) {
      if (!r.email) continue;
      await sendGuestDayEmail({
        to: r.email,
        name: r.name,
        lead: "The day has moved",
        title,
        when: words,
        where,
        hostName: inv.hostName,
        url: inviteUrl(inv.slug),
        note: "This is the new day and time. Your reply still stands — change it on the invitation if this no longer suits.",
      });
    }
  } catch (err) {
    console.error("[invitation] could not tell the guests it moved", err);
  }
}

/** The day is being taken out of the diary, and people were coming to it. */
async function tellGuestsItIsOff(eventId: string, journeyId: string) {
  try {
    const event = await prisma.journeyEvent.findFirst({
      where: { id: eventId, journeyId },
      select: {
        title: true,
        at: true,
        hasTime: true,
        endsAt: true,
        where: true,
        invitation: {
          select: {
            slug: true,
            hostName: true,
            revokedAt: true,
            replies: {
              where: { answer: { in: ["YES", "MAYBE"] }, email: { not: null } },
              select: { name: true, email: true },
            },
          },
        },
      },
    });
    const inv = event?.invitation;
    if (!event || !inv || inv.revokedAt || inv.replies.length === 0) return;
    for (const r of inv.replies) {
      if (!r.email) continue;
      await sendGuestDayEmail({
        to: r.email,
        name: r.name,
        lead: "This is not happening now",
        title: event.title,
        when: whenWords(event.at, event.hasTime, event.endsAt),
        where: event.where,
        hostName: inv.hostName,
        // No link. Deleting the event takes the invitation with it, so the
        // last word a guest gets must not be a button to a dead page.
        url: null,
        note: "It has been taken out of the diary, so please do not set off. Do speak to them if you need to — this is the last you will hear about it from us.",
      });
    }
  } catch (err) {
    console.error("[invitation] could not tell the guests it is off", err);
  }
}


/**
 * Let somebody else in on a surprise.
 *
 * ── Why they are told, and told alone ────────────────────────────────────
 * Because a person cannot help plan something they do not know about, and
 * planning it together is the whole point. The notification goes to them and
 * to nobody else — the one message that must never go out is the one that
 * reaches the person the day is for.
 *
 * Anyone already in on it may ask another, and nobody may remove the one who
 * thought of it. Co-conspirators, not an owner and their guests.
 */
export async function letThemIn(
  eventId: string,
  userId: string,
): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };

  const event = await prisma.journeyEvent.findFirst({
    where: { id: eventId, journeyId: who.journeyId },
    select: {
      at: true,
      title: true,
      surprise: true,
      createdById: true,
      planners: { select: { userId: true } },
    },
  });
  if (!event || !maySee(event, who.userId)) {
    return { ok: false, error: "That day is no longer here." };
  }
  if (!event.surprise) {
    return { ok: false, error: "That day is not a surprise — everyone can see it." };
  }
  if (event.planners.length >= PLANNERS_MAX) {
    return {
      ok: false,
      error: `That is as many as can be in on one surprise — ${PLANNERS_MAX}.`,
    };
  }
  if (userId === event.createdById) {
    return { ok: false, error: "They thought of it — they are already in on it." };
  }

  // They must be in this journey. Otherwise this is a way to show somebody a
  // day they were never entitled to.
  const member = await prisma.membership.findFirst({
    where: { journeyId: who.journeyId, userId },
    select: { userId: true },
  });
  if (!member) return { ok: false, error: "They are not in this circle." };

  await prisma.surprisePlanner.upsert({
    where: { eventId_userId: { eventId, userId } },
    update: {},
    create: { eventId, userId, addedBy: who.userId },
  });

  const asker = await prisma.user.findUnique({
    where: { id: who.userId },
    select: { name: true },
  });
  const askerName = asker?.name?.trim().split(/\s+/)[0] || "Someone";
  await notify({
    userId,
    type: "appointment",
    title: `${askerName} has let you in on a surprise: ${event.title}`,
    body: "Nobody else can see it. Keep it that way.",
    href: dayPath(eventId),
    journeyId: who.journeyId,
  }).catch(() => {});

  revalidatePath("/appointments");
  revalidatePath("/journey");
  return { ok: true };
}

/** Take somebody back out. The one who thought of it cannot be removed. */
export async function letThemOut(
  eventId: string,
  userId: string,
): Promise<Result> {
  const who = await requireHouse();
  if (!who) return { ok: false, error: "This is the household's diary." };
  const event = await prisma.journeyEvent.findFirst({
    where: { id: eventId, journeyId: who.journeyId },
    select: {
      at: true,
      surprise: true,
      createdById: true,
      planners: { select: { userId: true } },
    },
  });
  if (!event || !maySee(event, who.userId)) {
    return { ok: false, error: "That day is no longer here." };
  }
  if (userId === event.createdById) {
    return { ok: false, error: "They thought of it — they stay." };
  }

  await prisma.surprisePlanner.deleteMany({ where: { eventId, userId } });
  revalidatePath("/appointments");
  revalidatePath("/journey");
  return { ok: true };
}
