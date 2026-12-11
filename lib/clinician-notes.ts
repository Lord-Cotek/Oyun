import { prisma } from "@/lib/prisma";
import { logAccess } from "@/lib/health-log-db";
import { notify } from "@/lib/notify";

/**
 * Notes between a doctor and the mother who shares her records with them.
 *
 * ── The rules ────────────────────────────────────────────────────────────
 *  1. Only a doctor starts a thread, on one of her tests or in general, and
 *     only while she shares with them (clinicianAccess).
 *  2. She replies, and so can the doctor. Her partner reads, never writes,
 *     and reads only while she shares her health log with the household —
 *     the same rule as her readings and tests (logAccess).
 *  3. Each doctor's threads are theirs and hers. Another doctor she shares
 *     with never sees them.
 *  4. When the sharing ends the doctor loses sight of them at once; she
 *     keeps them, and can no longer reply. They are in her data export.
 *  5. Notes are removed by their author, never edited.
 *  6. A notification says a note arrived and from whom — never what it says,
 *     never which result it is about. She reads it in Oyun.
 *  7. Not a channel for anything urgent, and both sides are told so where
 *     they write.
 */

export const NOTE_MAX = 2000;

export function cleanNote(body: unknown): string | null {
  const s = String(body ?? "").replace(/\r\n/g, "\n").trim().slice(0, NOTE_MAX);
  return s.length ? s : null;
}

export type NoteMessage = {
  id: string;
  byClinician: boolean;
  authorName: string;
  body: string;
  when: string;
  mine: boolean;
  removed: boolean;
};

export type NoteThread = {
  id: string;
  linkId: string | null;
  doctorName: string;
  /** Sharing still on: replies are open. */
  live: boolean;
  checkId: string | null;
  checkTitle: string | null;
  messages: NoteMessage[];
  lastAt: number;
};

/**
 * Threads in a journey, newest activity first. `linkId` narrows them to one
 * doctor (a doctor's own view); without it, every doctor's (her view).
 */
export async function loadThreads(opts: { journeyId: string; linkId?: string; viewerId: string; tz: string }): Promise<NoteThread[]> {
  const notes = await prisma.clinicianNote.findMany({
    where: { journeyId: opts.journeyId, ...(opts.linkId ? { linkId: opts.linkId } : {}) },
    orderBy: { createdAt: "asc" },
    take: 2000,
    select: {
      id: true,
      rootId: true,
      linkId: true,
      checkId: true,
      checkTitle: true,
      authorId: true,
      byClinician: true,
      authorName: true,
      body: true,
      createdAt: true,
      removedAt: true,
      link: { select: { endedAt: true, clinician: { select: { displayName: true, title: true } } } },
    },
  });
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: opts.tz });
  const roots = new Map<string, NoteThread>();
  for (const n of notes) {
    if (n.rootId) continue;
    const c = n.link?.clinician;
    roots.set(n.id, {
      id: n.id,
      linkId: n.linkId,
      doctorName: c ? [c.displayName, c.title].filter(Boolean).join(", ") : n.authorName,
      live: !!n.link && !n.link.endedAt,
      checkId: n.checkId,
      checkTitle: n.checkTitle,
      messages: [],
      lastAt: 0,
    });
  }
  for (const n of notes) {
    const t = roots.get(n.rootId ?? n.id);
    if (!t) continue;
    t.messages.push({
      id: n.id,
      byClinician: n.byClinician,
      authorName: n.authorName,
      body: n.removedAt ? "" : n.body,
      when: fmt(n.createdAt),
      mine: !!n.authorId && n.authorId === opts.viewerId,
      removed: !!n.removedAt,
    });
    t.lastAt = Math.max(t.lastAt, n.createdAt.getTime());
  }
  return [...roots.values()].sort((a, b) => b.lastAt - a.lastAt);
}

/**
 * Who in her household is told a doctor wrote: her, and her partner while
 * she shares her health log with the household (rule 2).
 */
export async function householdReaders(journeyId: string): Promise<{ userId: string; isMother: boolean }[]> {
  const members = await prisma.membership.findMany({
    where: { journeyId, role: { in: ["MOTHER", "PARTNER"] } },
    select: { userId: true, role: true },
  });
  const out: { userId: string; isMother: boolean }[] = [];
  for (const m of members) {
    if (m.role === "MOTHER") out.push({ userId: m.userId, isMother: true });
    else if (await logAccess(m.userId, journeyId).catch(() => null)) out.push({ userId: m.userId, isMother: false });
  }
  return out;
}

/** Tell her household a doctor wrote — who, and where to read it; never what (rule 6). */
export async function tellHousehold(journeyId: string, doctor: string, opts: { onTest: boolean; reply: boolean }) {
  const title = opts.reply ? `${doctor} replied to a note.` : opts.onTest ? `${doctor} left a note on one of your tests.` : `${doctor} left you a note.`;
  for (const r of await householdReaders(journeyId)) {
    await notify({
      userId: r.userId,
      type: "health_shared",
      title,
      body: "Open Oyun to read it.",
      href: "/health/doctor#notes",
      // Her doctor may write about a result she should act on; she hears
      // by email too if she has email on. Her partner by the app alone.
      email: r.isMother,
    });
  }
}
