import { prisma } from "@/lib/prisma";
import { type ReactionData } from "@/lib/reaction-emojis";

export type ReactionTarget =
  | "ENCOURAGEMENT"
  | "CHECKIN"
  | "LETTER"
  | "PRAYER"
  // A word of remembrance after a loss: a heart or a hug, so a word left in
  // grief is answered rather than only read.
  | "REMEMBRANCE";

/** Aggregated reactions for a set of targets, plus which ones the viewer made. */
export async function getReactionsFor(
  targetType: ReactionTarget,
  targetIds: string[],
  viewerId: string,
): Promise<Record<string, ReactionData>> {
  const map: Record<string, ReactionData> = {};
  for (const id of targetIds) map[id] = { counts: {}, mine: [] };
  if (targetIds.length === 0) return map;

  try {
    const rows = await prisma.reaction.findMany({
      where: { targetType, targetId: { in: targetIds } },
    });
    for (const r of rows) {
      const d = map[r.targetId] ?? (map[r.targetId] = { counts: {}, mine: [] });
      d.counts[r.emoji] = (d.counts[r.emoji] ?? 0) + 1;
      if (r.userId === viewerId) d.mine.push(r.emoji);
    }
  } catch {
    // If the Reaction table hasn't been migrated yet, degrade to "no
    // reactions" rather than taking down the whole page. Once the SQL is
    // applied, reactions appear on the next load.
  }
  return map;
}
