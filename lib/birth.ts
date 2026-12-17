/**
 * The arithmetic of a birth that did not wait for its due date.
 *
 * ── Why this is its own file ─────────────────────────────────────────────
 * The form that logs a birth is a client component, and it needs to say
 * "that's 30 weeks and 2 days" while she is still choosing the date. So the
 * sums live here, with no imports, where both the browser and the server can
 * reach them without dragging the whole of `lib/journey.ts` along.
 *
 * ── The two dates ────────────────────────────────────────────────────────
 * `Journey.dueDate` is the pivot of the whole app (see lib/stage.ts): once a
 * birth is logged it becomes the birth date, so every month count from there
 * is the baby's real age. That is right, and it stays. What it loses is the
 * due date itself, and an early baby needs it: weeks at birth, and corrected
 * age, are both counted from it. So the due date as it stood when the birth
 * was logged is kept in `Journey.originalDueDate`.
 *
 * ── What this is not ─────────────────────────────────────────────────────
 * Arithmetic, not advice. Oyun says what the calendar says — 30 weeks and 2
 * days, a corrected age of six weeks — and leaves every judgement about the
 * baby's health to the people caring for them.
 */

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const TERM_DAYS = 280; // 40 weeks
/** The first day a birth can be logged: 20 weeks of pregnancy. */
export const EARLIEST_BIRTH_WEEKS = 20;
/** Before 37 weeks a birth is counted as early (preterm). */
export const TERM_FROM_DAYS = 37 * 7;
/** Corrected age is shown until the baby's second birthday. */
const CORRECTED_UNTIL_MONTHS = 24;
const DAYS_PER_MONTH = 30.436875;

/** Whole calendar days from a to b, ignoring the hour either was stored at. */
function dayDiff(a: Date, b: Date): number {
  const ua = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  const ub = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  return Math.round((ub - ua) / MS_PER_DAY);
}

export interface Gestation {
  /** Completed weeks of pregnancy at birth. */
  weeks: number;
  /** Days into that week, 0..6. */
  days: number;
  /** Total days of pregnancy at birth. */
  totalDays: number;
  /** Born before 37 weeks. */
  early: boolean;
}

/** How far along the pregnancy was on the day of the birth. */
export function gestationAtBirth(dueDate: Date, birthDate: Date): Gestation {
  const totalDays = Math.max(0, TERM_DAYS + dayDiff(dueDate, birthDate));
  return {
    weeks: Math.floor(totalDays / 7),
    days: totalDays % 7,
    totalDays,
    early: totalDays < TERM_FROM_DAYS,
  };
}

/** "30 weeks and 2 days" — the same reading the pregnancy weeks use. */
export function weeksLabel(weeks: number, days: number): string {
  const w = `${weeks} week${weeks === 1 ? "" : "s"}`;
  return days === 0 ? w : `${w} and ${days} day${days === 1 ? "" : "s"}`;
}

/** The earliest date that can be logged as the birth: 20 weeks. */
export function earliestBirthDate(dueDate: Date): Date {
  return new Date(dueDate.getTime() - (TERM_DAYS - EARLIEST_BIRTH_WEEKS * 7) * MS_PER_DAY);
}

/** "3 weeks", "5 months" — an age in the unit people use for it. */
export function ageLabel(days: number): string {
  if (days < 7) return `${days} day${days === 1 ? "" : "s"}`;
  if (days < 9 * 7) {
    const w = Math.floor(days / 7);
    return `${w} week${w === 1 ? "" : "s"}`;
  }
  const m = Math.floor(days / DAYS_PER_MONTH);
  return `${m} month${m === 1 ? "" : "s"}`;
}

export interface EarlyArrival {
  gestation: Gestation;
  /** Age from the birth date, in days. */
  ageDays: number;
  /**
   * Age from the due date, in days. Negative while the due date is still
   * ahead — the weeks the baby would otherwise have spent in the womb.
   */
  correctedDays: number;
  /** Whether corrected age is still worth showing (under two years). */
  showCorrected: boolean;
}

/**
 * Everything the early-arrival card needs, or null when there is nothing to
 * say: no birth logged with a due date to compare, or a baby who came at term.
 */
export function earlyArrival(
  originalDueDate: Date | null | undefined,
  birthDate: Date,
  now: Date = new Date(),
): EarlyArrival | null {
  if (!originalDueDate) return null;
  const gestation = gestationAtBirth(originalDueDate, birthDate);
  if (!gestation.early) return null;
  const ageDays = Math.max(0, dayDiff(birthDate, now));
  return {
    gestation,
    ageDays,
    correctedDays: dayDiff(originalDueDate, now),
    showCorrected: ageDays < CORRECTED_UNTIL_MONTHS * DAYS_PER_MONTH,
  };
}

/**
 * Which birth prompt, if any, the household sees on the journey page.
 *
 *  - none   before 20 weeks, or once a birth is logged
 *  - quiet  20 weeks to three weeks before the due date: one small line, so
 *           an early arrival can be logged without the page asking every day
 *  - card   the last three weeks: the question, asked plainly
 *  - open   past the due date: the form itself
 */
export function birthPrompt(input: {
  born: boolean;
  week?: number;
  daysToGo: number;
  birthRecorded: boolean;
}): "none" | "quiet" | "card" | "open" {
  if (input.birthRecorded) return "none";
  if (input.born) return "open";
  if (input.daysToGo <= 21) return "card";
  if ((input.week ?? 0) >= EARLIEST_BIRTH_WEEKS) return "quiet";
  return "none";
}

/** yyyy-mm-dd for a date input, read in UTC like every stored date here. */
export function toDateInput(d: Date): string {
  return d.toISOString().slice(0, 10);
}
