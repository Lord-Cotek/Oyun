import { prisma } from "@/lib/prisma";
import { isSealedFor } from "@/lib/letters-seal";
import { letterPath } from "@/lib/open-item";

/**
 * Who may read, react to, and now reply to a letter.
 *
 * ── Why this is a function and not a paragraph in two places ─────────────
 * The rule already existed, written out inside the reaction action. Adding
 * replies meant either writing it a second time or lifting it out. Two copies
 * of a permission rule is one rule and one bug waiting: the day somebody
 * tightens reading and forgets replying, the app leaks — quietly, and in the
 * one room where the words are most private. So it lives here, and both
 * callers ask it the same question.
 *
 * ── The rule ─────────────────────────────────────────────────────────────
 * The mother and her partner — and, for a letter to the baby that somebody
 * in the circle wrote, that writer, while the parents have opened the
 * children's pages to the circle (Journey.circleSeesChild, see
 * lib/child-access.ts). Nobody else, ever: a grandmother reads her own
 * letter, never the parents' and never another grandmother's.
 *
 * Both kinds of letter here are theirs: the ones they write to each other,
 * and the ones they write to the baby. The circle can be wide on this journey
 * — a mother, a sister, a friend, an accountability partner — and none of
 * them belong in these two. A letter to a child who cannot read yet is still
 * a letter between the people keeping it for them.
 *
 * Checked even when the page has already rendered the letter, because a server
 * action is reachable without the page in front of it: a signed-in supporter
 * can call it with any id they can guess.
 */
export type LetterAccess =
  | { ok: false }
  | { ok: true; journeyId: string; authorId: string; toBaby: boolean };

export async function letterAccess(
  userId: string,
  letterId: string,
): Promise<LetterAccess> {
  const letter = await prisma.letter.findUnique({
    where: { id: letterId },
    select: { journeyId: true, authorId: true, toBaby: true, openOn: true },
  });
  if (!letter) return { ok: false };
  // Sealed to everyone but its writer until its day — replies included.
  if (isSealedFor(letter, userId)) return { ok: false };

  const member = await prisma.membership.findFirst({
    where: { journeyId: letter.journeyId, userId },
    select: { role: true, journey: { select: { circleSeesChild: true } } },
  });
  if (!member) return { ok: false };
  if (member.role !== "MOTHER" && member.role !== "PARTNER") {
    // The circle: their own letter to the baby, while the door is open.
    const own = letter.toBaby && letter.authorId === userId && member.journey.circleSeesChild;
    if (!own) return { ok: false };
  }

  return {
    ok: true,
    journeyId: letter.journeyId,
    authorId: letter.authorId,
    toBaby: letter.toBaby,
  };
}

/**
 * Both kinds of letter are read in the same room — and, given an id, on a
 * page of its own.
 *
 * It was an anchor in that room, `/letters#letter-…`, which needs the right
 * tab open, the letter inside the page's limit and an anchor drawn for it
 * before it can work. It was failing at least two of those. See
 * app/letters/[id]/page.tsx.
 *
 * Optional because the room is a sensible answer when there is no one letter
 * in question.
 */
export function letterHref(letterId?: string): string {
  return letterId ? letterPath(letterId) : "/letters";
}
