import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { isHousehold } from "@/lib/roles";

/**
 * Who may see the children's pages, the firsts and the year book.
 *
 * ── The rule ─────────────────────────────────────────────────────────────
 * The two of them, always. The wider circle — grandparents, an aunt, a dear
 * friend — only while the parents have switched on "Let the circle see the
 * children's pages" (Journey.circleSeesChild, on /circle), and then only to
 * look, to write a letter to the baby, and to add a memory to a first. Never
 * to edit or delete what the parents kept, never health, jabs, doctors or
 * appointments.
 *
 * Off by default, and switching it off closes every one of those doors at
 * once, because each page and each action asks this one function.
 *
 * Asked by the pages AND the actions: a server action is reachable without
 * its page in front of it.
 */
export type ChildViewer = {
  userId: string;
  journeyId: string;
  role: string;
  /** The mother or her partner: everything, as before. */
  household: boolean;
};

/** The viewer's active journey, if they may see the children at all. */
export async function childViewer(userId: string): Promise<ChildViewer | null> {
  const active = await getActiveMembership(userId);
  if (!active) return null;
  const household = isHousehold(active.role);
  if (!household && !active.journey.circleSeesChild) return null;
  return { userId, journeyId: active.journey.id, role: active.role, household };
}

/** Whether the parents have opened the children's pages to the circle. */
export async function circleMaySee(journeyId: string): Promise<boolean> {
  const j = await prisma.journey.findUnique({ where: { id: journeyId }, select: { circleSeesChild: true } });
  return !!j?.circleSeesChild;
}

/** The two who keep the journey, for telling them something happened. */
export async function householdIds(journeyId: string): Promise<string[]> {
  const rows = await prisma.membership.findMany({
    where: { journeyId, role: { in: ["MOTHER", "PARTNER"] } },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}
