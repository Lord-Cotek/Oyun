import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

/**
 * A notice can be about a journey other than the one you have open.
 *
 * A grandmother in two daughters' circles, or a mother who is also in her
 * sister's, taps "Ada prayed for your request" while her sister's journey is
 * the active one. Every item page looks things up in the ACTIVE journey only,
 * so it answered "not found" for something that is plainly hers to see.
 *
 * So, before an item page looks: if the item lives in another journey this
 * person belongs to, switch to that journey (through /journey/open, because
 * only a route handler may set the cookie) and come straight back. If they
 * are not a member there, nothing happens and the page's own not-found
 * stands — an id from another family is still simply not there.
 */
export type HopKind = "prayer" | "word" | "checkin" | "letter" | "post";

async function journeyOf(kind: HopKind, id: string): Promise<string | null> {
  const where = { where: { id }, select: { journeyId: true } } as const;
  const row =
    kind === "prayer"
      ? await prisma.prayerRequest.findUnique(where)
      : kind === "word"
        ? await prisma.encouragement.findUnique(where)
        : kind === "checkin"
          ? await prisma.checkIn.findUnique(where)
          : kind === "letter"
            ? await prisma.letter.findUnique(where)
            : await prisma.post.findUnique(where);
  return row?.journeyId ?? null;
}

export async function followToItsJourney(opts: {
  kind: HopKind;
  id: string;
  userId: string;
  activeJourneyId: string;
  /** Where to come back to — this page's own path. */
  path: string;
}) {
  const journeyId = await journeyOf(opts.kind, opts.id).catch(() => null);
  if (!journeyId || journeyId === opts.activeJourneyId) return;
  const member = await prisma.membership.findFirst({
    where: { journeyId, userId: opts.userId },
    select: { id: true },
  });
  if (!member) return;
  redirect(
    `/journey/open?j=${encodeURIComponent(journeyId)}&to=${encodeURIComponent(opts.path)}`,
  );
}
