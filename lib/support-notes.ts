import { prisma } from "@/lib/prisma";
import { localNow } from "@/lib/morning-send";
import { zonedInstant } from "@/lib/medication";

/**
 * "I prayed for you" and "I reached out", as the people on the receiving end
 * see them — see SupportNote in prisma/schema.prisma and
 * app/journey/support-actions.ts.
 *
 * Days are local days. A friend in Lagos who prays at eleven at night has
 * prayed that day, not the next one in UTC, and "Prayed for you today" means
 * the reader's today.
 */

export type SupportKind = "PRAYED" | "REACHED_OUT";
export { SUPPORT_WORD_MAX } from "@/lib/support-words";

/** The calendar day where this person is, stamped at midnight UTC (@db.Date). */
export function localDayOf(timeZone: string | null | undefined, now = new Date()): Date {
  return localNow(now, timeZone ?? null).day;
}

/** The instant this person's day began. */
export function startOfLocalDay(timeZone: string | null | undefined, now = new Date()): Date {
  const day = localDayOf(timeZone, now).toISOString().slice(0, 10);
  try {
    return zonedInstant(day, "00:00", timeZone || "UTC");
  } catch {
    return new Date(`${day}T00:00:00.000Z`);
  }
}

/** The two people support is given to: her, and her husband (or husbands-in-law, none). */
export async function supportRecipients(journeyId: string) {
  const [journey, partners] = await Promise.all([
    prisma.journey.findUnique({
      where: { id: journeyId },
      select: { ownerId: true, owner: { select: { name: true } } },
    }),
    prisma.membership.findMany({
      where: { journeyId, role: "PARTNER" },
      select: { userId: true, user: { select: { name: true } } },
    }),
  ]);
  return {
    mother: journey ? { id: journey.ownerId, name: journey.owner.name?.trim() || "her" } : null,
    partners: partners.map((p) => ({ id: p.userId, name: p.user.name?.trim() || "him" })),
  };
}

export type MineToday = {
  prayed: { toIds: string[]; text: string | null };
  reachedOut: { toIds: string[]; text: string | null };
};

/** What this giver has already marked today, for the buttons' state. */
export async function mySupportToday(journeyId: string, userId: string, timeZone: string | null): Promise<MineToday> {
  const day = localDayOf(timeZone);
  const rows = await prisma.supportNote
    .findMany({ where: { journeyId, fromId: userId, day }, select: { kind: true, toId: true, text: true } })
    .catch(() => []);
  const pick = (kind: SupportKind) => {
    const r = rows.filter((x) => x.kind === kind);
    return { toIds: r.map((x) => x.toId), text: r.find((x) => x.text)?.text ?? null };
  };
  return { prayed: pick("PRAYED"), reachedOut: pick("REACHED_OUT") };
}

export type ReceivedGiver = {
  fromId: string;
  name: string;
  prayed: boolean;
  reachedOut: boolean;
  /** Any word they added, newest first, one per kind at most. */
  words: string[];
  thanked: boolean;
  /** Prayed / reached out as GENERAL: "held you in mind". */
  held: boolean;
};

/**
 * Who stood with this person today, one row per giver, and how many times in
 * the last seven days. Read by the home screen of the mother and her partner.
 */
export async function supportReceived(
  journeyId: string,
  userId: string,
  timeZone: string | null,
): Promise<{ today: ReceivedGiver[]; week: number }> {
  const since = startOfLocalDay(timeZone);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [rows, week] = await Promise.all([
    prisma.supportNote
      .findMany({
        where: { journeyId, toId: userId, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
        select: {
          fromId: true,
          kind: true,
          text: true,
          thankedAt: true,
          from: { select: { name: true, voice: true } },
        },
      })
      .catch(() => []),
    prisma.supportNote.count({ where: { journeyId, toId: userId, createdAt: { gte: weekAgo } } }).catch(() => 0),
  ]);
  const by = new Map<string, ReceivedGiver>();
  for (const r of rows) {
    const g =
      by.get(r.fromId) ??
      ({
        fromId: r.fromId,
        name: r.from.name?.trim().split(/\s+/)[0] || "Someone",
        prayed: false,
        reachedOut: false,
        words: [],
        thanked: true,
        held: r.from.voice === "GENERAL",
      } as ReceivedGiver);
    if (r.kind === "PRAYED") g.prayed = true;
    if (r.kind === "REACHED_OUT") g.reachedOut = true;
    if (r.text && !g.words.includes(r.text)) g.words.push(r.text);
    // Thanked only when every note from them today has been.
    if (!r.thankedAt) g.thanked = false;
    by.set(r.fromId, g);
  }
  return { today: [...by.values()], week };
}
