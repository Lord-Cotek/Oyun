import type { Prisma } from "@prisma/client";

/**
 * Who "the family" is when a broadcast is for the people keeping a journey.
 *
 * Not shared with Ìdílé — lib/broadcast.ts is, and asks this file — because
 * the two apps mean different people by it. Here it is the mother and her
 * partner: not the circle around them, not a doula, not a doctor.
 *
 * Only a journey that is still going. A note saying "come back and see
 * what is new" must never reach a mother whose journey ended in a loss, so a
 * membership counts only on a journey that is ACTIVE.
 */
export const FAMILY_MEMBERSHIP: Prisma.MembershipWhereInput = {
  role: { in: ["MOTHER", "PARTNER"] },
  journey: { status: "ACTIVE" },
};

export const FAMILY_WORDS = {
  label: "Mothers and partners",
  short: "mothers and partners",
  hint: "The two keeping each journey — not their circle, doulas or doctors. Never a journey marked as a loss. Only those who accept email.",
};

/**
 * Signs that somebody has been here since `since`: a visit, or something
 * they wrote or logged. Only when, never what.
 */
export function activeSince(since: Date): Prisma.UserWhereInput[] {
  return [
    { lastSeenAt: { gte: since } },
    { posts: { some: { createdAt: { gte: since } } } },
    { postComments: { some: { createdAt: { gte: since } } } },
    { healthReadings: { some: { createdAt: { gte: since } } } },
  ];
}

/**
 * The opposite of activeSince: no sign of them since `since`.
 *
 * Written out rather than as NOT(activeSince), because in SQL a comparison
 * with an empty lastSeenAt is neither true nor false, and NOT of that drops
 * the row — so everybody never seen at all, the quietest of all, would
 * silently fall out.
 */
export function quietSince(since: Date): Prisma.UserWhereInput[] {
  return [
    { OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: since } }] },
    { posts: { none: { createdAt: { gte: since } } } },
    { postComments: { none: { createdAt: { gte: since } } } },
    { healthReadings: { none: { createdAt: { gte: since } } } },
  ];
}
