/**
 * A doula's courses and classes — the plain rules. No database, so pages,
 * actions, the daily run and the browser can all use them.
 *
 * ── Courses ──────────────────────────────────────────────────────────────
 * A course is lessons from her library in an order she chooses, each with a
 * moment it reaches a family: when they join the course, at a week of
 * pregnancy, or a number of weeks after the birth. A released lesson becomes
 * an ordinary send (DoulaSend, with the course named on it), so the family
 * reads, ticks and marks it done just as any other lesson, and nothing is
 * released twice.
 *
 * A starter outline gives her headings only — the topics, in a sensible
 * order, at sensible weeks. Oyun writes none of the teaching: each starter
 * lesson is a draft of headings for her to fill in her own words, and a draft
 * reaches nobody until she says it is ready.
 *
 * After a pregnancy loss nothing more is released on a schedule: birth
 * preparation arriving by itself then would be cruel. What she sends by hand
 * is hers to judge.
 *
 * ── Classes ──────────────────────────────────────────────────────────────
 * A class has a time, a place or a link, and places if she likes. She invites
 * families; each family answers for itself and says how many are coming.
 * Families do not see each other unless she chooses: by default a family sees
 * only how many are going.
 */

export const RELEASES = [
  { key: "NOW", label: "When they join" },
  { key: "WEEK", label: "At a week of pregnancy" },
  { key: "BIRTH", label: "Weeks after the birth" },
] as const;
export type Release = (typeof RELEASES)[number]["key"];
export const isRelease = (v: unknown): v is Release => RELEASES.some((r) => r.key === v);

export type FamilyPosition = { born: boolean; week: number | null; weeksSinceBirth: number | null; loss: boolean };

/** Where a family is, from the journey's date — the same reading as the rest of Oyun. */
export function familyPosition(dueDate: Date, status: string | null | undefined, now: Date = new Date()): FamilyPosition {
  const days = (dueDate.getTime() - now.getTime()) / 86_400_000;
  const loss = status === "LOSS";
  if (days > 0) {
    const ga = Math.max(0, Math.min(280, Math.round(280 - days)));
    return { born: false, week: Math.max(1, Math.min(40, Math.floor(ga / 7))), weeksSinceBirth: null, loss };
  }
  return { born: true, week: null, weeksSinceBirth: Math.floor(-days / 7), loss };
}

/** Has this course item reached a family where they are now? */
export function isReleased(release: string, at: number | null | undefined, p: FamilyPosition): boolean {
  if (release === "NOW") return true;
  if (p.loss) return false;
  const n = Math.max(0, Number(at ?? 0));
  if (release === "WEEK") return p.born || (p.week ?? 0) >= n;
  if (release === "BIRTH") return p.born && (p.weeksSinceBirth ?? 0) >= n;
  return false;
}

/** "When they join", "At week 32", "When the baby arrives", "2 weeks after birth". */
export function releaseLabel(release: string, at: number | null | undefined): string {
  if (release === "WEEK") return `At week ${at ?? 0}`;
  if (release === "BIRTH") return !at ? "When the baby arrives" : `${at} ${at === 1 ? "week" : "weeks"} after birth`;
  return "When they join";
}

/** A release setting from her form, made sensible. */
export function cleanRelease(release: unknown, at: unknown): { release: Release; releaseAt: number | null } {
  const r = isRelease(release) ? release : "NOW";
  if (r === "NOW") return { release: r, releaseAt: null };
  const n = Math.round(Number(at));
  if (r === "WEEK") return { release: r, releaseAt: Number.isFinite(n) ? Math.max(4, Math.min(42, n)) : 28 };
  return { release: r, releaseAt: Number.isFinite(n) ? Math.max(0, Math.min(104, n)) : 0 };
}

/** The order items reach a family: joining first, then pregnancy weeks, then after birth. */
export function releaseOrder(release: string, at: number | null | undefined): number {
  if (release === "NOW") return 0;
  if (release === "WEEK") return 100 + (at ?? 0);
  return 1000 + (at ?? 0);
}

type Starter = { title: string; release: Release; at: number | null; headings: string[] };
export type Outline = { key: string; title: string; about: string; items: Starter[] };

/**
 * Starter outlines: headings only. Topics a doula commonly covers, in a
 * common order — hers to rename, reorder, re-time, delete or add to. No
 * teaching, no medical claims: those are hers to write.
 */
export const OUTLINES: Outline[] = [
  {
    key: "birth",
    title: "Preparing for birth",
    about: "From the third trimester to the day itself.",
    items: [
      { title: "Welcome, and how we will work together", release: "NOW", at: null, headings: ["About me", "How I support you", "How to reach me"] },
      { title: "Your body in the third trimester", release: "WEEK", at: 28, headings: ["What is changing", "What is usual", "When to call your midwife or doctor"] },
      { title: "The stages of labour", release: "WEEK", at: 30, headings: ["Early labour", "Active labour", "Transition", "Birth", "The placenta"] },
      { title: "Breathing and relaxation", release: "WEEK", at: 31, headings: ["Why it helps", "Patterns to practise", "Practising together"] },
      { title: "Comfort positions and movement", release: "WEEK", at: 32, headings: ["Upright and active", "Resting positions", "Using a ball or a chair"] },
      { title: "The birth partner's role", release: "WEEK", at: 33, headings: ["Before the day", "During labour", "Speaking up", "Looking after yourself"] },
      { title: "Questions to ask about interventions", release: "WEEK", at: 34, headings: ["Monitoring", "Induction", "Pain relief options", "Assisted birth", "Questions to ask"] },
      { title: "If you need a caesarean", release: "WEEK", at: 35, headings: ["Planned and unplanned", "What happens on the day", "Recovery"] },
      { title: "Writing your birth preferences", release: "WEEK", at: 35, headings: ["What matters most to you", "Your preferences", "Sharing them with your care team"] },
      { title: "Packing your hospital bag", release: "WEEK", at: 35, headings: ["For labour", "For after the birth", "For the baby", "For the birth partner"] },
      { title: "When to go in", release: "WEEK", at: 36, headings: ["Signs labour has started", "When to call", "Getting there"] },
    ],
  },
  {
    key: "after",
    title: "The fourth trimester",
    about: "The first weeks at home, for all of you.",
    items: [
      { title: "The first days at home", release: "BIRTH", at: 0, headings: ["Rest and recovery", "Visitors", "Asking for help"] },
      { title: "Feeding your baby", release: "BIRTH", at: 0, headings: ["The first feeds", "Positions", "Where to get help"] },
      { title: "Caring for your newborn", release: "BIRTH", at: 0, headings: ["Sleep", "Nappies", "Bathing", "Cord care"] },
      { title: "Your recovery", release: "BIRTH", at: 1, headings: ["Healing", "Your pelvic floor", "When to call your doctor or midwife"] },
      { title: "Emotional health", release: "BIRTH", at: 1, headings: ["The first weeks", "When it is more than tiredness", "Support for partners too"] },
      { title: "Your birth story", release: "BIRTH", at: 2, headings: ["Talking it through", "Questions you still have"] },
      { title: "Settling into a rhythm", release: "BIRTH", at: 4, headings: ["Sleep for everyone", "Going out", "Looking ahead"] },
    ],
  },
];

/** A starter lesson's body: her headings, nothing under them yet. */
export const starterBody = (headings: string[]) => headings.map((h) => `## ${h}`).join("\n\n");

// ── Classes ──────────────────────────────────────────────────────────────

export const CLASS_TITLE_MAX = 140;
export const CLASS_ABOUT_MAX = 4000;
export const PEOPLE_MAX = 4;

/**
 * A wall-clock time she typed ("2027-03-04T18:30") in a time zone, as an
 * instant. Two passes, so a time on either side of a clock change lands on
 * the hour she meant.
 */
export function wallTimeToInstant(local: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(local ?? "").trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let tz: string;
  try {
    tz = new Intl.DateTimeFormat("en-GB", { timeZone }).resolvedOptions().timeZone;
  } catch {
    tz = "UTC";
  }
  const offset = (at: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        .formatToParts(new Date(at))
        .map((p) => [p.type, p.value]),
    );
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - at;
  };
  let t = want - offset(want);
  t = want - offset(t);
  return Number.isFinite(t) ? new Date(t) : null;
}

/** The instant as "2027-03-04T18:30" on the clock in a time zone, for her form. */
export function instantToWallTime(at: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** "Thu 4 Mar 2027, 18:30" in the reader's own time zone. */
export function classWhen(at: Date, timeZone: string): string {
  try {
    return at.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
  } catch {
    return at.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  }
}

/** Places left, counting people who said yes. Null when she set no limit. */
export function placesLeft(capacity: number | null | undefined, seats: { answer: string | null; people: number }[]): number | null {
  if (!capacity) return null;
  const taken = seats.filter((s) => s.answer === "YES").reduce((n, s) => n + Math.max(1, s.people), 0);
  return Math.max(0, capacity - taken);
}

/**
 * Can this family say yes for this many people? A family already going may
 * always keep or lower its number; raising it, or saying yes afresh, needs
 * the places.
 */
export function canTakeSeats(capacity: number | null | undefined, seats: { linkId: string; answer: string | null; people: number }[], linkId: string, people: number): boolean {
  if (!capacity) return true;
  const others = seats.filter((s) => s.linkId !== linkId && s.answer === "YES").reduce((n, s) => n + Math.max(1, s.people), 0);
  const mine = seats.find((s) => s.linkId === linkId);
  if (mine?.answer === "YES" && people <= mine.people) return true;
  return others + people <= capacity;
}

/** What a bell says about a class, for one reader. A folded class's title is not said aloud. */
export function classNotice(
  doulaFirst: string,
  kind: "invite" | "changed" | "cancelled" | "reminder",
  title: string,
  when: string,
  folded: boolean,
): { title: string; body: string } {
  const name = folded ? "A class (it includes faith content)" : title;
  if (kind === "invite") return { title: `${doulaFirst} invited you to a class`, body: `${name} · ${when}` };
  if (kind === "changed") return { title: `${doulaFirst} changed a class`, body: `${name} · now ${when}` };
  if (kind === "cancelled") return { title: `${doulaFirst} cancelled a class`, body: `${name} · was ${when}` };
  return { title: "Your class is coming up", body: `${name} · ${when}` };
}
