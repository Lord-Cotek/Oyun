import { prisma } from "@/lib/prisma";

/**
 * Who prayed, by name, for each request — the wall used to show only a
 * number, which told the asker that somebody cared and never who.
 */
export async function prayedNames(requestIds: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  if (requestIds.length === 0) return out;
  const rows = await prisma.prayerPray
    .findMany({
      where: { requestId: { in: requestIds } },
      orderBy: { createdAt: "asc" },
      select: { requestId: true, user: { select: { name: true } } },
    })
    .catch(() => []);
  for (const r of rows) {
    (out[r.requestId] ??= []).push(r.user.name?.trim().split(/\s+/)[0] || "Someone");
  }
  return out;
}

/** How many different people have prayed for anything on this wall. */
export async function peoplePraying(journeyId: string): Promise<number> {
  const rows = await prisma.prayerPray
    .groupBy({ by: ["userId"], where: { request: { journeyId } } })
    .catch(() => []);
  return rows.length;
}

export type PrayerUpdateView = {
  id: string;
  kind: "WORD" | "UPDATE";
  text: string;
  authorName: string;
  mine: boolean;
  createdAt: string;
};

/** Words and updates on one request, oldest first: it reads as a conversation. */
export async function prayerUpdates(requestId: string, viewerId: string): Promise<PrayerUpdateView[]> {
  const rows = await prisma.prayerUpdate
    .findMany({
      where: { requestId },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, kind: true, text: true, userId: true, createdAt: true, user: { select: { name: true } } },
    })
    .catch(() => []);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind === "UPDATE" ? "UPDATE" : "WORD",
    text: r.text,
    authorName: r.user.name?.trim() || "A member",
    mine: r.userId === viewerId,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** How many words and updates each request has, for the wall's cards. */
export async function updateCounts(requestIds: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (requestIds.length === 0) return out;
  const rows = await prisma.prayerUpdate
    .groupBy({ by: ["requestId"], where: { requestId: { in: requestIds } }, _count: { _all: true } })
    .catch(() => []);
  for (const r of rows) out[r.requestId] = r._count._all;
  return out;
}
