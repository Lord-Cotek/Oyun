import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { onceNotice } from "@/lib/once-notice";
import { localNow } from "@/lib/morning-send";
import { isOn } from "@/lib/flags";
import { appointmentTitle, dueStage, reminderLead, whenLabel } from "@/lib/appointments";
import { appointmentPath } from "@/lib/open-item";
import { itemsFor, statusOf, type Stage } from "@/lib/prenatal";
import { checklistFacts } from "@/lib/prenatal-db";
import { computePosition } from "@/lib/stage";

/**
 * The notices that belong to a person's own morning, in their own time zone,
 * from the job that runs every fifteen minutes (app/api/cron/health):
 *
 *  - a jab due tomorrow, to the two parents (jab_due);
 *  - "three months old today", to the household and the circle, and the
 *    first birthday (month_day);
 *  - about two and six weeks after the birth, a gentle word to her about
 *    the mood check (wellbeing);
 *  - a prenatal test's usual window opening this week, to her (test_window);
 *  - an appointment a week ahead and the day before (appointment_reminder).
 *
 * ── Why here and not in the daily run ───────────────────────────────────
 * The daily run fires once, at 07:00 UTC: eleven in Dubai, two in the
 * morning in Toronto, and on the wrong calendar day for half the world. A
 * jab "tomorrow" worked out on London's day is a day wrong in Auckland. So
 * each person is reached in the hour they chose for the morning note
 * (User.morningHour), and every date is their own today.
 *
 * ── Once each ───────────────────────────────────────────────────────────
 * Every notice is claimed in OnceNotice, keyed by person and thing, before it
 * is sent: four runs in that hour, a retry or a redeploy cannot send it twice.
 *
 * ── Never after a loss ──────────────────────────────────────────────────
 * A journey that is not ACTIVE, or that is complete, gets none of these.
 * Telling a grieving family their child would have been three months old
 * today is a cruelty no reminder is worth.
 */

const DAY = 86_400_000;

/** Claimed before it is sent — lib/once-notice.ts. */
const once = onceNotice;

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const firstName = (n: string | null | undefined) => n?.trim().split(/\s+/)[0] || null;

/**
 * Whole months from a birth day to a day, and whether that day is the
 * monthsary. A child born on the 31st has theirs on the last day of a
 * shorter month, so nobody's month is skipped.
 */
export function monthsary(birth: Date, todayMs: number): number | null {
  const t = new Date(todayMs);
  const by = birth.getUTCFullYear(), bm = birth.getUTCMonth(), bd = birth.getUTCDate();
  const months = (t.getUTCFullYear() - by) * 12 + (t.getUTCMonth() - bm);
  if (months < 1) return null;
  const lastOfMonth = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(bd, lastOfMonth);
  return t.getUTCDate() === day ? months : null;
}

export interface FamilyRun {
  people: number;
  jabs: number;
  months: number;
  wellbeing: number;
  tests: number;
  appointments: number;
}

export async function sendFamilyNotices(now = new Date()): Promise<FamilyRun> {
  const run: FamilyRun = { people: 0, jabs: 0, months: 0, wellbeing: 0, tests: 0, appointments: 0 };
  const apptsOn = await isOn("appointment-reminders");
  const people = await prisma.user.findMany({
    where: { suspendedAt: null, memberships: { some: { journey: { status: "ACTIVE", completedAt: null } } } },
    select: {
      id: true,
      timeZone: true,
      morningHour: true,
      memberships: {
        where: { journey: { status: "ACTIVE", completedAt: null } },
        select: {
          role: true,
          journey: {
            select: {
              id: true,
              dueDate: true,
              originalDueDate: true,
              circleSeesChild: true,
              owner: { select: { name: true } },
              children: { select: { id: true, name: true, birthDate: true } },
            },
          },
        },
      },
    },
  });

  for (const p of people) {
    const { hour, day } = localNow(now, p.timeZone);
    if (hour !== p.morningHour) continue;
    run.people += 1;
    const today = day.getTime();

    for (const m of p.memberships) {
      const j = m.journey;
      const household = m.role === "MOTHER" || m.role === "PARTNER";
      try {
        if (household) run.jabs += await jabsTomorrow(p.id, j.id, today);
        run.months += await monthDays(p.id, m.role, j, today);
        if (m.role === "MOTHER") {
          run.wellbeing += await wellbeing(p.id, j, today);
          run.tests += await testWindows(p.id, j, now);
        }
        if (household && apptsOn) run.appointments += await appointmentStages(p.id, j.id, now, p.timeZone, today);
      } catch {
        // One family's trouble must not keep the rest of the world waiting.
      }
    }
  }
  return run;
}

// ── A jab tomorrow ─────────────────────────────────────────────────────────

async function jabsTomorrow(userId: string, journeyId: string, today: number): Promise<number> {
  const tomorrow = new Date(today + DAY);
  const jabs = await prisma.childJab.findMany({
    where: { dueOn: tomorrow, givenOn: null, child: { journeyId } },
    select: { id: true, name: true, child: { select: { id: true, name: true } } },
  });
  let sent = 0;
  for (const jab of jabs) {
    // The day is in the key: a jab moved to another day is told again.
    if (!(await once(userId, `jab:${jab.id}:${dayKey(tomorrow.getTime())}`))) continue;
    await notify({
      userId,
      type: "jab_due",
      title: `Tomorrow: ${firstName(jab.child.name) ?? "the baby"}'s ${jab.name}.`,
      body: "By the date on your list. If the clinic gave you another, change it on the child's page.",
      href: `/child/${jab.child.id}`,
      journeyId,
    });
    // Bookkeeping for the household: when it was first said.
    await prisma.childJab.updateMany({ where: { id: jab.id, remindedAt: null }, data: { remindedAt: new Date() } });
    sent += 1;
  }
  return sent;
}

// ── "N months today" ───────────────────────────────────────────────────────

async function monthDays(
  userId: string,
  role: string,
  j: { id: string; circleSeesChild: boolean; children: { id: string; name: string; birthDate: Date | null }[] },
  today: number,
): Promise<number> {
  const household = role === "MOTHER" || role === "PARTNER";
  let sent = 0;
  for (const c of j.children) {
    if (!c.birthDate || c.birthDate.getTime() > today) continue;
    const n = monthsary(c.birthDate, today);
    // Two years is the journey's own ending, told by lib/journey-complete.ts.
    if (n === null || n < 1 || n > 23) continue;
    if (!(await once(userId, `month:${c.id}:${n}`))) continue;
    const name = firstName(c.name) ?? "Your little one";
    // The circle opens the child's page only if she has let them in.
    const href = household || j.circleSeesChild ? `/child/${c.id}` : "/journey";
    if (n === 12) {
      await notify({
        userId,
        type: "month_day",
        title: `${name} is one today! 🎂`,
        body: household ? "A whole year. Keep a photo or a letter for today." : "A whole year. Send them a word today.",
        href,
        journeyId: j.id,
      });
    } else {
      await notify({
        userId,
        type: "month_day",
        title: `${name} is ${n} month${n === 1 ? "" : "s"} old today 💛`,
        body: household ? "Keep a first, a photo or a letter for today." : "Thank God with them for every one of these months.",
        plain: household ? undefined : { title: `${name} is ${n} month${n === 1 ? "" : "s"} old today 💛`, body: "Send them a word for every one of these months." },
        href,
        journeyId: j.id,
      });
    }
    sent += 1;
  }
  return sent;
}

// ── Her wellbeing, after the birth ─────────────────────────────────────────

/**
 * About two weeks and about six weeks after the birth: the baby blues should
 * have lifted by the first, and the second is near the postnatal check. Three
 * days' grace each, so a missed morning is not a missed word. Nothing after
 * a loss (the journey is not ACTIVE there, so this is never reached).
 */
async function wellbeing(
  userId: string,
  j: { id: string; dueDate: Date; originalDueDate: Date | null; children: { birthDate: Date | null }[] },
  today: number,
): Promise<number> {
  // Only once a birth is known: recorded (originalDueDate kept, dueDate then
  // the birthday) or a child with a birth date. A due date that has merely
  // passed is not a birth.
  const born = j.children.map((c) => c.birthDate).filter((d): d is Date => !!d && d.getTime() <= today + DAY);
  if (!j.originalDueDate && born.length === 0) return 0;
  const on = born.length ? new Date(Math.min(...born.map((d) => d.getTime()))) : j.dueDate;
  const birth = Date.UTC(on.getUTCFullYear(), on.getUTCMonth(), on.getUTCDate());
  const since = Math.round((today - birth) / DAY);
  const at = since >= 14 && since <= 16 ? 14 : since >= 42 && since <= 44 ? 42 : null;
  if (at === null) return 0;
  if (!(await once(userId, `wellbeing:${j.id}:${at}`))) return 0;
  await notify({
    userId,
    type: "wellbeing",
    title: at === 14 ? "Two weeks. How are you, really?" : "Six weeks. How are you doing?",
    body:
      at === 14
        ? "The tearful days after a birth usually lift by now. If they have not, the mood check in Health takes two minutes and is yours alone."
        : "Around the postnatal check is a good time to take the mood check again, and to bring the result with you.",
    href: "/health/mood",
    journeyId: j.id,
  });
  return 1;
}

// ── A test's usual window opening ──────────────────────────────────────────

/**
 * When the usual window for a test on her checklist opens — the week it
 * starts, not every week it is open — one notice for all the tests that open
 * together, each claimed once. Hidden ("not doing this") and done tests are
 * left alone. Says what is usually offered, never what she should have.
 */
async function testWindows(userId: string, j: { id: string; dueDate: Date }, now: Date): Promise<number> {
  // The same stage the checklist page shows (lib/prenatal-db.ts stageOf).
  const pos = computePosition(j.dueDate, now);
  const stage: Stage = pos.born
    ? { born: true, weeksAfter: Math.floor((now.getTime() - j.dueDate.getTime()) / (7 * DAY)) }
    : { born: false, week: pos.week ?? 0 };
  const nowWeek = stage.born ? stage.weeksAfter : stage.week;
  const [settings, rows, facts] = await Promise.all([
    prisma.healthLogSettings.findUnique({ where: { journeyId: j.id }, select: { conditions: true } }),
    prisma.prenatalCheck.findMany({ where: { journeyId: j.id }, select: { key: true, doneOn: true, hidden: true, weekFrom: true, weekTo: true } }),
    checklistFacts(j.id),
  ]);
  const byKey = new Map(rows.filter((r) => r.key).map((r) => [r.key!, r]));
  const opening: { key: string; title: string }[] = [];
  for (const i of itemsFor(settings?.conditions ?? [], facts)) {
    const r = byKey.get(i.key);
    if (r?.hidden || r?.doneOn) continue;
    const weeks: [number, number] | null = r?.weekFrom != null && r?.weekTo != null ? [r.weekFrom, r.weekTo] : i.weeks ?? null;
    const base = { weeks, afterBirth: i.afterBirth ?? null };
    if (statusOf(base, stage, false) !== "due") continue;
    const w = stage.born ? base.afterBirth : base.weeks;
    if (!w || w[0] !== nowWeek) continue;
    opening.push({ key: i.key, title: i.title });
  }
  const fresh: string[] = [];
  for (const o of opening) if (await once(userId, `test:${j.id}:${o.key}`)) fresh.push(o.title);
  if (fresh.length === 0) return 0;
  const list = fresh.length === 1 ? fresh[0] : `${fresh.slice(0, -1).join(", ")} and ${fresh[fresh.length - 1]}`;
  await notify({
    userId,
    type: "test_window",
    title: fresh.length === 1 ? `This week: the usual time for ${list}.` : `This week: the usual time for ${fresh.length} checks.`,
    body: `${fresh.length === 1 ? "" : `${list}. `}Clinics differ — check with your doctor, midwife or clinic whether and when they do ${fresh.length === 1 ? "it" : "them"}.`,
    href: "/health/tests",
    journeyId: j.id,
  });
  return fresh.length;
}

// ── Appointments, a week ahead and the day before ──────────────────────────

/**
 * The week-ahead and day-before reminders, by the reader's own day. The
 * daily run used to send these at 07:00 UTC on London's calendar, which made
 * "tomorrow" wrong by a day for somebody far enough east or west. "This
 * morning" stays in lib/own-morning.ts.
 *
 * A stage the daily run already stamped on the appointment was said before
 * this moved here, and is left alone.
 */
async function appointmentStages(userId: string, journeyId: string, now: Date, timeZone: string | null, today: number): Promise<number> {
  const appts = await prisma.appointment.findMany({
    where: { journeyId, attendedAt: null, cancelledAt: null, at: { gte: new Date(today), lt: new Date(today + 8 * DAY) } },
    select: {
      id: true, kind: true, title: true, at: true, hasTime: true, where: true,
      attendedAt: true, cancelledAt: true, remindedWeekAt: true, remindedDayAt: true, remindedMorningAt: true,
    },
  });
  let sent = 0;
  for (const a of appts) {
    const stage = dueStage(a, now, timeZone);
    if (stage !== "week" && stage !== "day") continue;
    // The appointment's day is in the key: one that is moved is told again.
    if (!(await once(userId, `appt:${a.id}:${stage}:${dayKey(a.at.getTime())}`))) continue;
    await notify({
      userId,
      type: "appointment_reminder",
      title: `${reminderLead(stage)}: ${appointmentTitle(a.kind, a.title)}, ${whenLabel(a.at, a.hasTime, now, timeZone)}.`,
      body: a.where ? `At ${a.where}.` : undefined,
      href: appointmentPath(a.id),
      // An email too, for whoever asked for email: these two are worth one.
      email: true,
      journeyId,
    });
    sent += 1;
  }
  return sent;
}
