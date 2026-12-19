import { type AppointmentKind } from "@prisma/client";

/**
 * Appointments, and the rules for reminding somebody about them.
 *
 * The reminding is the point. A list of dates nobody is told about is a
 * calendar you have to remember to open, which is the thing that was already
 * failing. But a pregnant woman being pinged five times about one scan is
 * worse than not being told at all — she will turn the notifications off, and
 * then she gets nothing.
 *
 * So: at most three reminders per appointment, usually two, and they taper.
 */

export interface KindVoice {
  label: string;
  /** What it usually is, for the person choosing from a list. */
  hint: string;
  /**
   * Whether this is the sort of appointment worth a week's notice.
   *
   * A routine midwife check needs a day's warning. A scan or a consultant may
   * mean time off work, a lift, or somebody to sit with the other children —
   * and finding that out the night before is not enough. Everything else
   * would just be noise a week out.
   */
  weekAhead: boolean;
  /** A Tailwind tone token from the app's category palette. */
  tone: "amber" | "rose" | "sky" | "gold" | "green" | "plum";
}

const VOICE: Record<AppointmentKind, KindVoice> = {
  ANTENATAL: {
    label: "Antenatal check",
    hint: "The routine midwife or doctor appointment",
    weekAhead: false,
    tone: "rose",
  },
  SCAN: {
    label: "Scan",
    hint: "Dating, anomaly, growth — the ones you want someone with you for",
    weekAhead: true,
    tone: "sky",
  },
  TEST: {
    label: "Tests",
    hint: "Bloods, glucose, swabs",
    weekAhead: false,
    tone: "plum",
  },
  CONSULTANT: {
    label: "Consultant",
    hint: "A specialist — often worth planning around",
    weekAhead: true,
    tone: "amber",
  },
  POSTNATAL: {
    label: "Your own check",
    hint: "The mother's check after the birth — the one most easily skipped",
    weekAhead: false,
    tone: "rose",
  },
  BABY_CHECK: {
    label: "Baby's check",
    hint: "Weight, feeding, development",
    weekAhead: false,
    tone: "gold",
  },
  IMMUNISATION: {
    label: "Immunisation",
    hint: "The jabs, by age",
    weekAhead: false,
    tone: "green",
  },
  /**
   * Retired — see RETIRED_KINDS below and the note in schema.prisma. Kept here
   * because rendering and offering are different jobs: nothing will ever file
   * a class as an appointment again, but anything still sitting in the column
   * has to come back out with a word on it rather than a blank.
   */
  CLASS: {
    label: "Class",
    hint: "Antenatal or parenting classes",
    weekAhead: true,
    tone: "green",
  },
  OTHER: {
    label: "Something else",
    hint: "Anything with a date on it",
    weekAhead: false,
    tone: "amber",
  },
};

export function kindVoice(k: AppointmentKind): KindVoice {
  return VOICE[k] ?? VOICE.OTHER;
}

/**
 * Kinds nothing may be filed as any more.
 *
 * A class is a thing she chooses to go to, often with people she invites —
 * which makes it a day of her own, not a room she is called into. The ones
 * already written down were moved by scripts/move-classes.mjs.
 *
 * Listed rather than deleted so the difference is deliberate and in one place:
 * VOICE still knows how to say "Class", and this is what stops it being
 * offered.
 */
const RETIRED_KINDS: AppointmentKind[] = ["CLASS"];

/** What a form may offer, which is not the same as what VOICE can render. */
export const APPOINTMENT_KINDS = (Object.keys(VOICE) as AppointmentKind[]).filter(
  (k) => !RETIRED_KINDS.includes(k),
);

export function toKind(value: unknown): AppointmentKind {
  const v = String(value ?? "").toUpperCase();
  return (APPOINTMENT_KINDS as string[]).includes(v)
    ? (v as AppointmentKind)
    : "ANTENATAL";
}

/** What to call one, given it may or may not have been named. */
export function appointmentTitle(
  kind: AppointmentKind,
  title: string | null,
): string {
  return title?.trim() || kindVoice(kind).label;
}

// ── When to remind ────────────────────────────────────────────────────────
/**
 * The three moments, in the order they arrive.
 *
 * `week` only applies to the kinds that warrant it, so a woman with weekly
 * midwife checks in the third trimester is not told about each one twice.
 */
export type ReminderStage = "week" | "day" | "morning";

export const STAGE_DAYS: Record<ReminderStage, number> = {
  week: 7,
  day: 1,
  morning: 0,
};

/**
 * The calendar day it is now in a time zone, as midnight UTC of that date —
 * the same shape an appointment's day is kept in. An unknown zone reads as
 * UTC rather than throwing: an hour off is a smaller fault than no reminder.
 */
export function todayIn(now: Date, timeZone?: string | null): number {
  if (timeZone) {
    try {
      const p = Object.fromEntries(
        new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
          .formatToParts(now)
          .map((x) => [x.type, x.value]),
      ) as Record<string, string>;
      return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
    } catch {
      // fall through to UTC
    }
  }
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * Whole days between two instants, by calendar day.
 *
 * The appointment's day is the date on the letter, kept in UTC; "now" is
 * read in the reader's own time zone when it is given. Without one it is
 * UTC — which was every reminder's day before, and was a day wrong for
 * anybody far enough east or west at the hour the reminders went.
 */
export function daysUntil(at: Date, now: Date, timeZone?: string | null): number {
  const atDay = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  return Math.round((atDay - todayIn(now, timeZone)) / 86_400_000);
}

/**
 * Which reminder, if any, is due for this appointment right now.
 *
 * Returns null far more often than not — that is the design. A stage already
 * stamped is never returned again, and a stage whose day has passed is simply
 * skipped rather than fired late: being told on Thursday morning about a scan
 * that was on Tuesday helps nobody.
 */
export function dueStage(
  a: {
    kind: AppointmentKind;
    at: Date;
    hasTime: boolean;
    attendedAt: Date | null;
    cancelledAt: Date | null;
    remindedWeekAt: Date | null;
    remindedDayAt: Date | null;
    remindedMorningAt: Date | null;
  },
  now: Date,
  /** The reader's own zone — their today, not London's. */
  timeZone?: string | null,
): ReminderStage | null {
  if (a.attendedAt || a.cancelledAt) return null;
  const days = daysUntil(a.at, now, timeZone);
  if (days < 0) return null;

  if (days === 0) {
    // No hour on the letter means no morning reminder — there is nothing
    // useful to say beyond "today", which the day-before note already said.
    if (!a.hasTime || a.remindedMorningAt) return null;
    return "morning";
  }
  if (days === 1) return a.remindedDayAt ? null : "day";
  if (days <= 7 && kindVoice(a.kind).weekAhead) {
    return a.remindedWeekAt ? null : "week";
  }
  return null;
}

/** The column to stamp once a reminder has actually been sent. */
export const STAGE_COLUMN: Record<ReminderStage, string> = {
  week: "remindedWeekAt",
  day: "remindedDayAt",
  morning: "remindedMorningAt",
};

// ── Saying when ───────────────────────────────────────────────────────────
/** The clock part, when there is one. */
export function timeLabel(at: Date, hasTime: boolean): string | null {
  if (!hasTime) return null;
  return at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

/** The day, said the way a person would say it. */
export function dayLabel(at: Date, now = new Date(), timeZone?: string | null): string {
  const days = daysUntil(at, now, timeZone);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const weekday = at.toLocaleDateString("en-GB", {
    weekday: "long",
    timeZone: "UTC",
  });
  if (days > 1 && days < 7) return weekday;
  return at.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

/** The whole thing, for a notification: "Scan — tomorrow at 09:30". */
export function whenLabel(at: Date, hasTime: boolean, now = new Date(), timeZone?: string | null): string {
  const t = timeLabel(at, hasTime);
  const d = dayLabel(at, now, timeZone);
  return t ? `${d} at ${t}` : d;
}

/** How a reminder should open, by stage. */
export function reminderLead(stage: ReminderStage): string {
  switch (stage) {
    case "week":
      return "A week today";
    case "day":
      return "Tomorrow";
    default:
      return "This morning";
  }
}

export const TITLE_MAX = 120;
export const TEXT_MAX = 2000;
