import { cookies } from "next/headers";
import { NUDGE_CAP } from "@/lib/nudges";
import { isSealedFor, stillSealed } from "@/lib/letters-seal";
import { prisma } from "@/lib/prisma";
import { type Role } from "@prisma/client";
import { getReactionsFor } from "@/lib/reactions";
import { getRepliesFor } from "@/lib/letter-replies";
import { computePosition } from "@/lib/stage";
import { appointmentTitle, timeLabel } from "@/lib/appointments";

/** Remembers which journey a supporter is currently viewing. */
export const ACTIVE_JOURNEY_COOKIE = "oyun_journey";

/**
 * The current user's active journey and their role in it. A user may own a
 * journey (MOTHER) or accompany several others (PARTNER / ACCOUNTABILITY). We
 * honour the selected-journey cookie when it points at one they belong to;
 * otherwise we prefer the journey they own, then the oldest membership.
 */
export async function getActiveMembership(userId: string) {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: {
      journey: {
        include: {
          owner: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  if (memberships.length === 0) return null;

  const selectedId = cookies().get(ACTIVE_JOURNEY_COOKIE)?.value;
  const chosen =
    (selectedId && memberships.find((m) => m.journeyId === selectedId)) ||
    memberships.find((m) => m.journey.ownerId === userId) ||
    memberships[0];

  return {
    role: chosen.role as Role,
    journey: chosen.journey,
    membership: chosen,
    membershipCount: memberships.length,
  };
}

/** Every journey a user belongs to — for the switcher. Owned journey first. */
export async function getMyJourneys(userId: string) {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: {
      journey: {
        select: { id: true, ownerId: true, babyName: true, owner: { select: { name: true } } },
      },
    },
  });
  return memberships
    .map((m) => {
      const isOwner = m.journey.ownerId === userId;
      return {
        id: m.journey.id,
        label: isOwner
          ? "Your journey"
          : `${m.journey.owner.name ?? "Her"}${m.journey.babyName ? ` · ${m.journey.babyName}` : ""}`,
        role: m.role as Role,
        isOwner,
      };
    })
    .sort((a, b) => Number(b.isOwner) - Number(a.isOwner));
}

/** Whether the user already owns a journey (a mother owns only one at a time). */
export async function ownsJourney(userId: string): Promise<boolean> {
  const owned = await prisma.journey.findFirst({
    where: { ownerId: userId },
    select: { id: true },
  });
  return !!owned;
}

export async function getJourneyMembers(journeyId: string) {
  return prisma.membership.findMany({
    where: { journeyId },
    include: {
      user: { select: { id: true, name: true, email: true, image: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

/** The mother's most recent check-in — shown to partners only if shared. */
/**
 * A page of the shared "to each other" thread between the mother and her
 * husband — newest first, each with its emoji reactions for the viewer. Pass
 * `before` (an ISO timestamp) to fetch the letters older than that, so the
 * thread loads a page at a time instead of rendering years of letters at once.
 */
export async function getCoupleLetters(
  journeyId: string,
  viewerId: string,
  opts: { before?: string; limit?: number } = {},
) {
  const limit = opts.limit ?? 10;
  const letters = await prisma.letter.findMany({
    where: {
      journeyId,
      toBaby: false,
      ...(opts.before ? { createdAt: { lt: new Date(opts.before) } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    include: { author: { select: { id: true, name: true } } },
  });
  const hasMore = letters.length > limit;
  const page = hasMore ? letters.slice(0, limit) : letters;
  const ids = page.map((l) => l.id);
  const [reactions, replies] = await Promise.all([
    getReactionsFor("LETTER", ids, viewerId),
    getRepliesFor(ids),
  ]);
  return {
    items: page.map((l) => ({
      id: l.id,
      body: l.body,
      createdAt: l.createdAt.toISOString(),
      authorId: l.authorId,
      authorName: l.author.name ?? null,
      reactions: reactions[l.id] ?? { counts: {}, mine: [] },
      replies: replies[l.id] ?? [],
    })),
    hasMore,
  };
}

export type CoupleLettersPage = Awaited<ReturnType<typeof getCoupleLetters>>;
export type CoupleLetter = CoupleLettersPage["items"][number];

/**
 * One letter, in exactly the shape the list gives them in.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 * So a notification about a letter can land on the letter. It used to point
 * at `/letters#letter-…`, which needs four things to line up before it works:
 * the right tab open, the letter inside the page's limit, an anchor rendered
 * for it, and the scroll surviving everything that loads afterwards. A letter
 * written last month fails the second of those, and a letter to the baby
 * failed the third — BabyLetters drew no anchor at all. So a notification
 * about either opened the top of the room, which is what was reported.
 *
 * A page holding one letter needs none of the four.
 *
 * Returns the same fields as an item from getCoupleLetters — same reactions,
 * same replies — so the page and the list cannot drift into drawing two
 * different things.
 */
export async function getOneLetter(
  letterId: string,
  journeyId: string,
  viewerId: string,
) {
  const l = await prisma.letter.findFirst({
    // Scoped to the journey, so a letter id from another family is simply
    // not found rather than refused with an explanation.
    where: { id: letterId, journeyId },
    include: { author: { select: { id: true, name: true } } },
  });
  // A sealed letter has no page of its own until its day.
  if (!l || isSealedFor(l, viewerId)) return null;

  const [reactions, replies] = await Promise.all([
    getReactionsFor("LETTER", [l.id], viewerId),
    getRepliesFor([l.id]),
  ]);

  return {
    id: l.id,
    body: l.body,
    createdAt: l.createdAt.toISOString(),
    authorId: l.authorId,
    authorName: l.author.name ?? null,
    toBaby: l.toBaby,
    reactions: reactions[l.id] ?? { counts: {}, mine: [] },
    replies: replies[l.id] ?? [],
  };
}

/**
 * One prayer request, one word of encouragement, one check-in — each on its
 * own, for the page a notification opens.
 *
 * ── Why these three are grouped and written the same way ─────────────────
 * They are the three the rooms could not be trusted to show. Measured on a
 * phone, arriving from another page: the sixth-newest word was not rendered
 * at all, the fifty-first prayer was not rendered at all, and only the very
 * latest check-in was — so a reaction to anything older announced a thing
 * that was not there. The two that WERE rendered sat thousands of pixels down
 * a page that never scrolled.
 *
 * Each returns null rather than throwing, and each is scoped to the journey
 * so that an id from another family is simply not found. The page above turns
 * null into a 404 without saying which of the two it was.
 */
export async function getOnePrayer(
  prayerId: string,
  journeyId: string,
  viewerId: string,
  canManageAny: boolean,
) {
  const r = await prisma.prayerRequest.findFirst({
    where: { id: prayerId, journeyId },
    include: {
      author: { select: { name: true } },
      _count: { select: { prayers: true } },
      prayers: { where: { userId: viewerId }, select: { id: true }, take: 1 },
    },
  });
  if (!r) return null;

  const [reactions, held] = await Promise.all([
    getReactionsFor("PRAYER", [r.id], viewerId),
    heldCounts([r.id]),
  ]);
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    authorId: r.authorId,
    authorName: r.author.name,
    answered: !!r.answeredAt,
    answeredAt: r.answeredAt ? r.answeredAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    prayerCount: r._count.prayers,
    heldCount: held.get(r.id) ?? 0,
    didIPray: r.prayers.length > 0,
    // The same two people as in the room: whoever asked, and the mother.
    canManage: r.authorId === viewerId || canManageAny,
    reactions: reactions[r.id] ?? { counts: {}, mine: [] },
  };
}

export async function getOneWord(
  encouragementId: string,
  journeyId: string,
  viewerId: string,
) {
  const e = await prisma.encouragement.findFirst({
    where: { id: encouragementId, journeyId },
    include: { author: { select: { name: true } } },
  });
  if (!e) return null;

  const reactions = await getReactionsFor("ENCOURAGEMENT", [e.id], viewerId);
  return {
    id: e.id,
    body: e.body,
    verseRef: e.verseRef,
    createdAt: e.createdAt,
    authorName: e.author.name,
    reactions: reactions[e.id] ?? { counts: {}, mine: [] },
  };
}

export async function getOneCheckIn(
  checkInId: string,
  journeyId: string,
  viewerId: string,
) {
  const c = await prisma.checkIn.findFirst({
    where: { id: checkInId, journeyId },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!c) return null;

  const reactions = await getReactionsFor("CHECKIN", [c.id], viewerId);
  return {
    id: c.id,
    mood: c.mood,
    note: c.note,
    createdAt: c.createdAt,
    userId: c.userId,
    userName: c.user.name ?? null,
    reactions: reactions[c.id] ?? { counts: {}, mine: [] },
  };
}

/** Keepsake letters written to the baby, newest first, with reactions. */
export async function getBabyLetters(
  journeyId: string,
  viewerId: string,
  opts: { limit?: number } = {},
) {
  const limit = opts.limit ?? 30;
  const letters = await prisma.letter.findMany({
    // Every letter, sealed ones included — they are shown as envelopes in
    // their place, with the words left behind on the server.
    where: { journeyId, toBaby: true },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      author: { select: { id: true, name: true } },
      // Who it was written to, when it was written to one of them. Null is
      // "all of them", which is every letter from the pregnancy.
      child: { select: { id: true, name: true } },
    },
  });
  const ids = letters.map((l) => l.id);
  const [reactions, replies] = await Promise.all([
    getReactionsFor("LETTER", ids, viewerId),
    getRepliesFor(ids),
  ]);
  return letters.map((l) => {
    const sealed = isSealedFor(l, viewerId);
    return {
      id: l.id,
      // Never the words of a letter still sealed to this reader.
      body: sealed ? "" : l.body,
      sealed,
      openOn: l.openOn ? l.openOn.toISOString() : null,
      /** The writer's own letter, still sealed to everyone else. */
      sealedForOthers: !sealed && stillSealed(l.openOn),
      createdAt: l.createdAt.toISOString(),
      authorId: l.authorId,
      authorName: l.author.name ?? null,
      childId: l.child?.id ?? null,
      childName: l.child?.name ?? null,
      reactions: sealed ? { counts: {}, mine: [] } : reactions[l.id] ?? { counts: {}, mine: [] },
      replies: sealed ? [] : replies[l.id] ?? [],
    };
  });
}

export type BabyLetter = Awaited<ReturnType<typeof getBabyLetters>>[number];

export interface MemoryItem {
  id: string;
  kind: "milestone" | "letter";
  label: string;
  title: string;
  body: string | null;
  imageUrl: string | null;
  yearsAgo: number;
  dateLabel: string;
}

const MILESTONE_MEMORY_LABEL: Record<string, string> = {
  FIRST_KICK: "First kicks",
  ULTRASOUND: "A scan",
  HEARTBEAT: "A heartbeat",
  BIRTH: "The day they arrived",
  FIRST_SMILE: "A first smile",
  FIRST_WORD: "A first word",
  FIRST_STEPS: "First steps",
  ROLLED_OVER: "Rolling over",
  SAT_UP: "Sitting up",
  CRAWLED: "Crawling",
  FIRST_TOOTH: "A first tooth",
  FIRST_FOOD: "A first taste of food",
  DEDICATION: "A dedication or naming day",
  FIRST_BIRTHDAY: "A first birthday",
  SLEPT_THROUGH: "A night slept through",
  CUSTOM: "A first",
};

/**
 * "On this day" — keepsakes from earlier years that fall on today's calendar
 * date: milestones (firsts) and letters written to the baby. Returns the most
 * recent few, so the home can quietly resurface a memory. Empty most days.
 */
export async function getOnThisDay(
  journeyId: string,
  limit = 3,
): Promise<MemoryItem[]> {
  const now = new Date();
  const month = now.getUTCMonth();
  const date = now.getUTCDate();
  const thisYear = now.getUTCFullYear();
  const startOfYear = new Date(Date.UTC(thisYear, 0, 1));

  const [milestones, letters] = await Promise.all([
    prisma.milestone.findMany({
      where: { journeyId, occurredAt: { lt: startOfYear } },
      orderBy: { occurredAt: "desc" },
      take: 300,
      include: { child: { select: { name: true } } },
    }),
    prisma.letter.findMany({
      // Memories are only of letters already opened.
      where: {
        journeyId,
        toBaby: true,
        createdAt: { lt: startOfYear },
        OR: [{ openOn: null }, { openOn: { lte: new Date() } }],
      },
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { author: { select: { name: true } } },
    }),
  ]);

  const onDay = (d: Date) =>
    d.getUTCMonth() === month && d.getUTCDate() === date;
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });

  const items: MemoryItem[] = [];

  for (const m of milestones) {
    if (!onDay(m.occurredAt)) continue;
    items.push({
      id: `m-${m.id}`,
      kind: "milestone",
      label: MILESTONE_MEMORY_LABEL[m.kind] ?? "A first",
      title: m.title?.trim() || MILESTONE_MEMORY_LABEL[m.kind] || "A first",
      body: m.note?.trim() || null,
      imageUrl: m.photoUrls[0] ?? null,
      yearsAgo: thisYear - m.occurredAt.getUTCFullYear(),
      dateLabel: fmt(m.occurredAt),
    });
  }

  for (const l of letters) {
    if (!onDay(l.createdAt)) continue;
    items.push({
      id: `l-${l.id}`,
      kind: "letter",
      label: "A letter to your little one",
      title: l.author.name?.trim()
        ? `${l.author.name.trim().split(/\s+/)[0]} wrote`
        : "A letter",
      body: l.body,
      imageUrl: null,
      yearsAgo: thisYear - l.createdAt.getUTCFullYear(),
      dateLabel: fmt(l.createdAt),
    });
  }

  return items.sort((a, b) => a.yearsAgo - b.yearsAgo).slice(0, limit);
}

export interface UpcomingItem {
  id: string;
  label: string;
  detail: string | null;
  dateLabel: string;
  daysAway: number;
  tone: string;
}

const MS_PER_DAY = 86_400_000;
const DAYS_PER_MONTH = 30.436875;

function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

function upcomingDateLabel(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/**
 * A gentle look-ahead for the home — the next handful of things coming up:
 * the due date (or the baby's next month milestone once born), the real
 * appointments in the book, and any private nudges this member has set.
 * Sorted soonest-first; empty when nothing is on the horizon.
 *
 * `withAppointments` must be true only for the household. A scan date is
 * health information, and this strip is rendered on the supporter home too.
 */
export async function getUpcoming(
  journeyId: string,
  userId: string,
  dueDate: Date,
  withAppointments = false,
  windowDays = 45,
): Promise<UpcomingItem[]> {
  const now = new Date();
  const horizon = new Date(now.getTime() + windowDays * MS_PER_DAY);
  const pos = computePosition(dueDate, now);
  const items: UpcomingItem[] = [];

  if (!pos.born) {
    // The due date itself — always worth keeping in view while expecting.
    items.push({
      id: "due",
      label: "Due date",
      detail:
        pos.daysToGo > 0
          ? `${pos.daysToGo} day${pos.daysToGo === 1 ? "" : "s"} to go`
          : "any day now",
      dateLabel: upcomingDateLabel(dueDate),
      daysAway: daysBetween(now, dueDate),
      tone: "rose",
    });
    // The next trimester, if it falls within the window.
    const term = new Date(dueDate.getTime() - 280 * MS_PER_DAY); // week 0
    for (const [week, name] of [
      [13, "Second trimester"],
      [28, "Third trimester"],
    ] as const) {
      const at = new Date(term.getTime() + week * 7 * MS_PER_DAY);
      if (at > now && at <= horizon) {
        items.push({
          id: `tri-${week}`,
          label: name,
          detail: `week ${week}`,
          dateLabel: upcomingDateLabel(at),
          daysAway: daysBetween(now, at),
          tone: "plum",
        });
      }
    }
  } else if (typeof pos.month === "number" && pos.month < 24) {
    // The baby's next month milestone.
    const next = pos.month + 1;
    const at = new Date(dueDate.getTime() + next * DAYS_PER_MONTH * MS_PER_DAY);
    const birthday =
      next === 12 ? "First birthday" : next === 24 ? "Second birthday" : null;
    items.push({
      id: `age-${next}`,
      label: birthday ?? `${next} months old`,
      detail: birthday ? `${next} months` : null,
      dateLabel: upcomingDateLabel(at),
      daysAway: daysBetween(now, at),
      tone: birthday ? "gold" : "green",
    });
  }

  // The real appointment book — scans, checks, clinics. Household only.
  if (withAppointments) {
    // From the start of today, not from this minute: a 09:00 appointment is
    // still "today" when you open the app at lunchtime.
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const appts = await prisma.appointment.findMany({
      where: {
        journeyId,
        attendedAt: null,
        cancelledAt: null,
        at: { gte: startOfToday, lte: horizon },
      },
      orderBy: { at: "asc" },
      take: 6,
      select: { id: true, kind: true, title: true, at: true, hasTime: true, where: true },
    });
    for (const a of appts) {
      const time = timeLabel(a.at, a.hasTime);
      items.push({
        id: `appt-${a.id}`,
        label: appointmentTitle(a.kind, a.title),
        detail: [time, a.where].filter(Boolean).join(" · ") || null,
        dateLabel: upcomingDateLabel(a.at),
        daysAway: daysBetween(now, a.at),
        tone: "sky",
      });
    }
  }

  // Private nudges this member has set for themselves, coming up soon.
  const nudges = await prisma.nudge.findMany({
    where: { journeyId, userId, doneAt: null, dueAt: { gte: now, lte: horizon } },
    orderBy: { dueAt: "asc" },
    take: 6,
  });
  for (const n of nudges) {
    items.push({
      id: `nudge-${n.id}`,
      label: n.text,
      detail: "note to self",
      dateLabel: upcomingDateLabel(n.dueAt),
      daysAway: daysBetween(now, n.dueAt),
      tone: "sky",
    });
  }

  return items.sort((a, b) => a.daysAway - b.daysAway).slice(0, 6);
}

/**
 * Her latest check-in, as this viewer is allowed to see it.
 *
 * `hidden` is true when she has checked in but keeps her mood from this
 * viewer — see Journey.moodAudience — so the screen can say so honestly
 * rather than "she hasn't shared a check-in yet".
 */
export async function getLatestMotherCheckIn(journeyId: string, viewer: "PARTNER" | "CIRCLE") {
  const journey = await prisma.journey.findUnique({
    where: { id: journeyId },
    select: { ownerId: true, moodAudience: true },
  });
  if (!journey) return { checkIn: null, hidden: false };

  const checkIn = await prisma.checkIn.findFirst({
    where: { journeyId, userId: journey.ownerId },
    orderBy: { createdAt: "desc" },
  });
  if (!checkIn) return { checkIn: null, hidden: false };
  const may = moodVisibleTo(journey.moodAudience, viewer);
  return may ? { checkIn, hidden: false } : { checkIn: null, hidden: true };
}

/** The one rule for who sees her mood. */
export function moodVisibleTo(audience: string, viewer: "PARTNER" | "CIRCLE"): boolean {
  if (audience === "ME") return false;
  if (viewer === "PARTNER") return true;
  return audience === "CIRCLE";
}

export async function getOpenNudges(journeyId: string, userId: string) {
  return prisma.nudge.findMany({
    where: { journeyId, userId, doneAt: null },
    orderBy: { dueAt: "asc" },
    // Every open one. This used to stop at 10 while 12 could be open, so the
    // last two simply never showed.
    take: NUDGE_CAP,
  });
}

/** Recent encouragements written by someone OTHER than the viewer. */
export async function getEncouragementsForViewer(
  journeyId: string,
  viewerId: string,
  take = 5,
) {
  return prisma.encouragement.findMany({
    where: { journeyId, authorId: { not: viewerId } },
    orderBy: { createdAt: "desc" },
    take,
    include: { author: { select: { name: true } } },
  });
}

function utcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Prayer requests for a journey, with prayer counts and whether the viewer prayed. */
export async function getPrayerRequests(journeyId: string, viewerId: string) {
  const requests = await prisma.prayerRequest.findMany({
    where: { journeyId },
    orderBy: [{ createdAt: "desc" }],
    include: {
      author: { select: { name: true } },
      _count: { select: { prayers: true } },
      prayers: { where: { userId: viewerId }, select: { id: true }, take: 1 },
    },
    take: 50,
  });
  const held = await heldCounts(requests.map((r) => r.id));
  return requests.map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    authorId: r.authorId,
    authorName: r.author.name,
    answeredAt: r.answeredAt,
    createdAt: r.createdAt,
    prayerCount: r._count.prayers,
    heldCount: held.get(r.id) ?? 0,
    didIPray: r.prayers.length > 0,
  }));
}

/**
 * Of the people who held each request, how many chose Oyun without religious
 * content (lib/voice.ts). They pressed "Hold to send love", not "Hold to
 * pray", so a reader who chose faith is told "2 praying · 1 thinking of you"
 * rather than "3 praying" — the count says what each person actually did.
 */
async function heldCounts(requestIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!requestIds.length) return out;
  const rows = await prisma.prayerPray.groupBy({
    by: ["requestId"],
    where: { requestId: { in: requestIds }, user: { voice: "GENERAL" } },
    _count: { _all: true },
  });
  for (const r of rows) out.set(r.requestId, r._count._all);
  return out;
}

export type WorshipStreak = {
  doneToday: boolean;
  streak: number;
  last7: number;
};

/**
 * The same arithmetic, whoever kept the day.
 *
 * Pulled out when the circle got an altar of its own: two copies of "count
 * backwards from today until a gap" would have drifted the first time one of
 * them was touched, and a household and a grandmother deserve their days
 * counted the same way.
 */
function streakFrom(days: { day: Date }[]): WorshipStreak {
  const today = utcDay(new Date());
  const set = new Set(days.map((d) => d.day.getTime()));
  const doneToday = set.has(today.getTime());

  let streak = 0;
  const cursor = new Date(today);
  if (!doneToday) cursor.setUTCDate(cursor.getUTCDate() - 1);
  while (set.has(cursor.getTime())) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  let last7 = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    if (set.has(d.getTime())) last7 += 1;
  }

  return { doneToday, streak, last7 };
}

/** How far back either record is read. Sixty days is plenty for a week and a run. */
function streakSince(): Date {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 60);
  return utcDay(since);
}

/** The household's family-worship streak (journey-level, shared by both parents). */
export async function getWorshipStreak(journeyId: string): Promise<WorshipStreak> {
  return streakFrom(
    await prisma.worshipDay.findMany({
      where: { journeyId, day: { gte: streakSince() } },
      orderBy: { day: "desc" },
    }),
  );
}

/**
 * One person's own worship streak — the circle's altar.
 *
 * Keyed on the person, not on any journey: someone in two circles has one
 * record of their own faithfulness, and it does not reset when they look at
 * the other one. See PersonalWorshipDay.
 */
export async function getOwnWorshipStreak(userId: string): Promise<WorshipStreak> {
  return streakFrom(
    await prisma.personalWorshipDay.findMany({
      where: { userId, day: { gte: streakSince() } },
      orderBy: { day: "desc" },
    }),
  );
}

/** Today's support state plus a faithfulness streak of consecutive prayed days. */
export async function getSupportSummary(journeyId: string, userId: string) {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 60);
  const days = await prisma.supportDay.findMany({
    where: { journeyId, userId, day: { gte: utcDay(since) } },
    orderBy: { day: "desc" },
  });

  const today = utcDay(new Date());
  const todayRow = days.find((d) => d.day.getTime() === today.getTime());

  // Count consecutive days (ending today or yesterday) with prayed = true.
  const prayedSet = new Set(
    days.filter((d) => d.prayed).map((d) => d.day.getTime()),
  );
  let streak = 0;
  const cursor = new Date(today);
  // Allow the streak to be "alive" if they prayed today or yesterday.
  if (!prayedSet.has(today.getTime())) cursor.setUTCDate(cursor.getUTCDate() - 1);
  while (prayedSet.has(cursor.getTime())) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  const last7 = new Set<number>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    if (prayedSet.has(d.getTime())) last7.add(d.getTime());
  }

  return {
    prayedToday: !!todayRow?.prayed,
    reachedOutToday: !!todayRow?.reachedOut,
    streak,
    prayedLast7: last7.size,
  };
}
