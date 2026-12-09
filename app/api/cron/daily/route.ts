import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { letterHref } from "@/lib/letter-access";
import { CATEGORY_FIELDS, shouldInterrupt } from "@/lib/notify-prefs";

/** The notification switches, so an email can respect them as the push does. */
const PREF_SELECT = Object.fromEntries(CATEGORY_FIELDS.map((f) => [f, true])) as Record<
  (typeof CATEGORY_FIELDS)[number],
  true
>;
import { sendNotificationEmail, sendGuestDayEmail } from "@/lib/email";
import {
  dueStage,
  reminderLead,
  appointmentTitle,
  whenLabel,
  type ReminderStage,
} from "@/lib/appointments";
import { inviteAudience, inviteUrl } from "@/lib/invitations-db";
import { countForHost, headCount, whenWords } from "@/lib/invitations";
import { appointmentPath, dayPath } from "@/lib/open-item";
import { isOn } from "@/lib/flags";
import { recordRun, type Budget } from "@/lib/cron-run";
import { tidyLogs } from "@/lib/health";
import { removeFromStorage } from "@/lib/health-log-db";
import { completeJourneys } from "@/lib/journey-complete";
import { releaseCourses } from "@/lib/doula-release";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The daily reminder run.
 *
 * Vercel Cron calls this each morning with `Authorization: Bearer
 * $CRON_SECRET`; anything else is refused.
 *
 * ── Why this can be run twice without harm ───────────────────────────────
 * Every send first CLAIMS its own column on the appointment (an update that
 * only succeeds while the column is empty), and `dueStage` returns null for
 * a stage already stamped. So a retry, a double-schedule, or a
 * manual poke sends nothing a second time. That matters more here than in
 * most jobs: the failure mode of a reminder system is not silence, it is
 * pestering somebody until they turn it off — and then they get nothing at
 * all, including the one that mattered.
 *
 * ── Who is told ──────────────────────────────────────────────────────────
 * The mother and whoever walks beside her, and nobody else. A scan date is
 * health information; the wider circle sees it only if she puts it on the
 * prayer wall herself.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authz = req.headers.get("authorization");
  if (!secret || authz !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await recordRun("daily", maxDuration, (budget) => runDaily(budget));
  return NextResponse.json({ ok: true, ...result });
}

/**
 * Each part answers to its own switch in the admin centre, so pausing one
 * does not silence the others. A part that is off says so in the result.
 */
async function runDaily(budget: Budget) {
  const off: string[] = [];
  const apptsOn = await isOn("appointment-reminders");
  if (!apptsOn) off.push("appointment-reminders");
  const now = new Date();
  // A generous window either side of today, then `dueStage` decides precisely.
  const from = new Date(now.getTime() - 2 * 86_400_000);
  const to = new Date(now.getTime() + 9 * 86_400_000);

  const appointments = !apptsOn ? [] : await prisma.appointment.findMany({
    where: {
      at: { gte: from, lte: to },
      attendedAt: null,
      cancelledAt: null,
    },
    select: {
      id: true,
      kind: true,
      title: true,
      at: true,
      hasTime: true,
      where: true,
      attendedAt: true,
      cancelledAt: true,
      remindedWeekAt: true,
      remindedDayAt: true,
      remindedMorningAt: true,
      journey: {
        select: {
          id: true,
          status: true,
          memberships: {
            where: { role: { in: ["MOTHER", "PARTNER"] } },
            select: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  notifyByEmail: true,
                  ...PREF_SELECT,
                },
              },
            },
          },
        },
      },
    },
  });

  const STAMP: Record<ReminderStage, "remindedWeekAt" | "remindedDayAt" | "remindedMorningAt"> =
    {
      week: "remindedWeekAt",
      day: "remindedDayAt",
      morning: "remindedMorningAt",
    };

  let sent = 0;
  let people = 0;

  for (const a of appointments) {
    if (budget.out()) { budget.stopped(); break; }
    // A journey that ended in loss is left entirely alone. Reminding a
    // grieving mother about next Tuesday's antenatal check would be a cruelty
    // no feature is worth.
    if (a.journey.status !== "ACTIVE") continue;

    const stage = dueStage(a, now);
    if (!stage) continue;
    // "This morning" is sent by the hourly run at each person's own morning,
    // in their own time zone — see lib/own-morning.ts. At 07:00 UTC it
    // arrived after a nine o'clock scan in Dubai.
    if (stage === "morning") continue;

    // Claimed before anything is sent: only the run that fills this stage's
    // stamp sends it, so a retry or a second sweep never repeats it.
    const claimed = await prisma.appointment.updateMany({
      where: { id: a.id, [STAMP[stage]]: null },
      data: { [STAMP[stage]]: new Date() },
    });
    if (claimed.count === 0) continue;

    const name = appointmentTitle(a.kind, a.title);
    const when = whenLabel(a.at, a.hasTime, now);
    const title = `${reminderLead(stage)}: ${name}, ${when}.`;
    const body = a.where ? `At ${a.where}.` : undefined;

    for (const m of a.journey.memberships) {
      await notify({
        userId: m.user.id,
        type: "appointment_reminder",
        title,
        body,
        href: appointmentPath(a.id),
      });
      people += 1;

      // Email only where somebody asked for email, and only for the two
      // stages where an email is genuinely useful. A "this morning" email
      // arrives after they have already left the house.
      // And only if they have not switched these reminders off — the email
      // used to skip the check notify() makes for the push.
      if (
        m.user.email &&
        m.user.notifyByEmail &&
        shouldInterrupt("appointment_reminder", m.user)
      ) {
        await sendNotificationEmail({
          to: m.user.email,
          userId: m.user.id,
          name: m.user.name,
          title,
          body,
          href: appointmentPath(a.id),
        }).catch(() => {});
      }
    }

    sent += 1;
  }

  // ── Reminders people set for themselves ─────────────────────────────────
  // Told at each person's own morning, in their own time zone, by the hourly
  // run — see lib/own-morning.ts. Not here any more.

  const guestsOn = await isOn("guest-reminders");
  if (!guestsOn) off.push("guest-reminders");
  const lettersOn = await isOn("letter-openings");
  if (!lettersOn) off.push("letter-openings");
  const guests = guestsOn && !budget.out() ? await remindGuests(now, budget) : {};
  const hosts = guestsOn && !budget.out() ? await tellTheHosts(now, budget) : 0;
  const lettersOpened = lettersOn && !budget.out() ? await tellLettersOpening(now, budget) : 0;
  const afterNudges = guestsOn && !budget.out() ? await nudgeAfterTheDay(now, budget) : 0;
  const birthdayOn = await isOn("second-birthday");
  if (!birthdayOn) off.push("second-birthday");
  const secondBirthdays = birthdayOn && !budget.out() ? await completeJourneys(now, budget) : { completed: 0, told: 0 };
  // Old operational logs out — see tidyLogs. Never anything a family wrote.
  const tidied = budget.out() ? {} : await tidyLogs().catch(() => ({}));
  // Health photos uploaded for a reading that was never saved: out of
  // storage as well as out of the table. A day's grace for a slow save.
  const healthOrphans = budget.out() ? 0 : await sweepHealthOrphans(now).catch(() => 0);
  // A doula's course lessons reaching families at their week — see lib/doula-release.ts.
  const doulaCourses = budget.out() ? {} : await releaseCourses({ budget }).catch((e) => ({ error: String(e).slice(0, 200) }));
  if (budget.out()) budget.stopped();

  return {
    tidied,
    healthOrphans,
    doulaCourses,
    reminders: sent,
    notified: people,
    ...guests,
    hostDigests: hosts,
    lettersOpened,
    afterNudges,
    journeysCompleted: secondBirthdays.completed,
    secondBirthdaysTold: secondBirthdays.told,
    ...(off.length ? { off } : {}),
  };
}

/**
 * The morning after an invited day: one gentle word to the hosts — "How was
 * it?" — pointing at the place to add photos and say thank you. Only if
 * somebody said yes, only once, and to the same people who were told about
 * the replies (a surprise's planners, until it has passed — which by now it
 * has).
 */
async function nudgeAfterTheDay(now: Date, budget?: Budget) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const yesterday = new Date(today.getTime() - 86_400_000);
  const invitations = await prisma.invitation.findMany({
    where: {
      revokedAt: null,
      afterNudgedAt: null,
      event: { cancelledAt: null, at: { gte: yesterday, lt: today } },
      replies: { some: { answer: "YES" } },
    },
    select: { id: true, event: { select: { id: true, title: true } } },
  });
  let nudged = 0;
  for (const inv of invitations) {
    if (budget?.out()) { budget.stopped(); break; }
    // Claimed first: only the run that flips afterNudgedAt from empty sends.
    const claim = await prisma.invitation.updateMany({
      where: { id: inv.id, afterNudgedAt: null },
      data: { afterNudgedAt: new Date() },
    });
    if (claim.count === 0) continue;
    for (const userId of await inviteAudience(inv.event.id, now)) {
      await notify({
        userId,
        type: "appointment",
        title: `How was ${inv.event.title}? 💛`,
        body: "Add a few photos and a thank-you for coming — the guests can see them on the invitation, and you can send them on.",
        href: dayPath(inv.event.id),
      });
    }
    nudged += 1;
  }
  return nudged;
}

/**
 * The morning a sealed letter opens, the two of them are told — once.
 *
 * Today or yesterday only, so a missed run still says it the next morning
 * and nothing older is suddenly announced. Not to a family after a loss:
 * the letter still opens, quietly, but the app does not announce it.
 */
async function tellLettersOpening(now: Date, budget?: Budget) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const letters = await prisma.letter.findMany({
    where: {
      openOn: { lte: today, gte: new Date(today.getTime() - 86_400_000) },
      openedToldAt: null,
    },
    select: {
      id: true,
      createdAt: true,
      journeyId: true,
      author: { select: { name: true } },
      child: { select: { name: true } },
      journey: { select: { status: true } },
    },
  });
  let told = 0;
  for (const l of letters) {
    if (budget?.out()) { budget.stopped(); break; }
    // Claimed first — see the appointments above.
    const claimed = await prisma.letter.updateMany({
      where: { id: l.id, openedToldAt: null },
      data: { openedToldAt: new Date() },
    });
    if (claimed.count === 0) continue;
    if (l.journey.status === "ACTIVE") {
      const keepers = await prisma.membership.findMany({
        where: { journeyId: l.journeyId, role: { in: ["MOTHER", "PARTNER"] } },
        select: { userId: true },
      });
      const who = l.author.name?.trim().split(/\s+/)[0] || "Someone";
      for (const k of keepers) {
        await notify({
          userId: k.userId,
          type: "encouragement",
          title: `A letter opens today${l.child?.name ? ` — to ${l.child.name}` : ""} ✉︎`,
          body: `${who} sealed it on ${l.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.`,
          href: letterHref(l.id),
        });
      }
      told += 1;
    }
  }
  return told;
}

/**
 * A word to the guests, who are not in this app and cannot be notified in it.
 *
 * ── Why guests get different days from the household ─────────────────────
 * The household is reminded a week out, the day before and on the morning,
 * because they are the ones arranging it.
 *
 * A guest is a different person with a different problem. They said yes on a
 * bus three days ago; what they need is "it is tomorrow" — the one that
 * changes what they do that evening — and "it is today". Two, and only two:
 * a reminder every day is how people learn to ignore all of them, and that
 * does not stop being true because somebody is a guest.
 *
 * ── Why it is safe to run twice ──────────────────────────────────────────
 * Each stage is stamped on the invitation the moment it is sent, the same
 * shape Appointment already uses. A second run today finds the stamp and sends
 * nothing. One stamp covers everybody on the invitation, so a single address
 * that bounces does not hold the rest back and is not retried — the same
 * bargain the appointment reminders make, and the right one: the cost of a
 * retry loop here is somebody getting the same email four times.
 */
async function remindGuests(now: Date, budget?: Budget) {
  const startOfToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const horizon = new Date(startOfToday.getTime() + 2 * 86_400_000);

  const invitations = await prisma.invitation.findMany({
    where: {
      revokedAt: null,
      /**
       * Nothing that ever asked "which day suits?".
       *
       * While it is still a question there is no day to remind anybody of —
       * the event carries a placeholder, the earliest day offered, so an
       * unsettled poll whose first option fell tomorrow would email every
       * guest about a day nobody had chosen. And once it is settled they have
       * already had the one message that matters: the day, sent the moment it
       * was decided, which is both the news and the reminder.
       */
      options: { none: {} },
      event: { cancelledAt: null, at: { gte: startOfToday, lt: horizon } },
    },
    select: {
      id: true,
      slug: true,
      hostName: true,
      remindedDayBeforeAt: true,
      remindedMorningAt: true,
      // The map pin and the potluck sheet, which is what somebody looks for
      // the evening before.
      links: {
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: { kind: true, label: true, url: true },
      },
      event: {
        select: {
          id: true,
          title: true,
          at: true,
          hasTime: true,
          endsAt: true,
          where: true,
        },
      },
      replies: {
        // Somebody who said they cannot come is not reminded of it. That is
        // not a reminder, it is a reproach.
        where: { answer: { in: ["YES", "MAYBE"] }, email: { not: null } },
        select: { name: true, email: true, answer: true },
      },
    },
  });

  let stages = 0;
  let guests = 0;

  for (const inv of invitations) {

    if (budget?.out()) { budget.stopped(); break; }
    const away = Math.round(
      (Date.UTC(
        inv.event.at.getUTCFullYear(),
        inv.event.at.getUTCMonth(),
        inv.event.at.getUTCDate(),
      ) -
        startOfToday.getTime()) /
        86_400_000,
    );
    if (away !== 0 && away !== 1) continue;
    const today = away === 0;
    if (today ? inv.remindedMorningAt : inv.remindedDayBeforeAt) continue;
    // Claimed first — see the appointments above.
    const claimed = await prisma.invitation.updateMany({
      where: today
        ? { id: inv.id, remindedMorningAt: null }
        : { id: inv.id, remindedDayBeforeAt: null },
      data: today ? { remindedMorningAt: new Date() } : { remindedDayBeforeAt: new Date() },
    });
    if (claimed.count === 0) continue;

    if (inv.replies.length > 0) {
      const when = whenWords(inv.event.at, inv.event.hasTime, inv.event.endsAt);
      for (const r of inv.replies) {
        if (!r.email) continue;
        await sendGuestDayEmail({
          to: r.email,
          name: r.name,
          lead: today ? "Today" : "Tomorrow",
          title: inv.event.title,
          when,
          where: inv.event.where,
          hostName: inv.hostName,
          url: inviteUrl(inv.slug),
          links: inv.links,
          note:
            r.answer === "MAYBE"
              ? "You said you hoped to come. If you now know either way, the invitation still takes a change."
              : null,
        });
        guests += 1;
      }
    }

    stages += 1;
  }

  return { guestReminders: stages, guestsEmailed: guests };
}

/**
 * The evening before, to the household whose day it is.
 *
 * A guest needs one fact: it is tomorrow. She needs a number, and needs it the
 * night before rather than on the morning, because that is when the shopping
 * gets done and the chairs get counted.
 *
 * The test here is NOT the guests' one. A settled poll absolutely gets a
 * digest — somebody who has just chosen a day is exactly who needs the count.
 * What must not go out is a digest for an invitation whose placeholder date
 * happens to fall tomorrow while nobody has chosen anything.
 */
async function tellTheHosts(now: Date, budget?: Budget) {
  const startOfTomorrow = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  const endOfTomorrow = new Date(startOfTomorrow.getTime() + 86_400_000);

  const invitations = await prisma.invitation.findMany({
    where: {
      revokedAt: null,
      hostDigestAt: null,
      OR: [{ options: { none: {} } }, { settledAt: { not: null } }],
      event: {
        cancelledAt: null,
        at: { gte: startOfTomorrow, lt: endOfTomorrow },
      },
    },
    select: {
      id: true,
      event: {
        select: { id: true, journeyId: true, title: true, where: true },
      },
      replies: { select: { answer: true, partySize: true, name: true, note: true } },
    },
  });

  let sent = 0;
  for (const inv of invitations) {
    if (budget?.out()) { budget.stopped(); break; }
    // Claimed first — see the appointments above.
    const claimed = await prisma.invitation.updateMany({
      where: { id: inv.id, hostDigestAt: null },
      data: { hostDigestAt: new Date() },
    });
    if (claimed.count === 0) continue;
    const c = headCount(inv.replies);
    // The household — or, on a day still being kept as a surprise, only the
    // people in on it. See inviteAudience.
    const keepers = (await inviteAudience(inv.event.id, now)).map((userId) => ({ userId }));

    // The things guests actually wrote, which is where "we'll be late" and
    // "I'm bringing the cake" live. Capped, because this is a nudge.
    const words = inv.replies
      .filter((r) => r.note && r.answer !== "NO")
      .slice(0, 5)
      .map((r) => `${r.name}: ${r.note}`);

    // People and replies, each named — the same wording as the invitation
    // panel, so the digest and the screen it opens can never seem to differ.
    const said = countForHost(c);
    const body = [
      c.replied === 0
        ? "Nobody has replied to the invitation."
        : [said.headline, said.detail].filter(Boolean).join(" — ") + ".",
      said.rest && c.replied > 0 ? `${said.rest}.` : null,
      inv.event.where ? `At ${inv.event.where}.` : null,
      ...words,
    ]
      .filter(Boolean)
      .join("\n");

    for (const k of keepers) {
      await notify({
        userId: k.userId,
        type: "appointment",
        title: `Tomorrow: ${inv.event.title} — ${
          c.coming ? `${c.coming} coming` : "nobody has said yes yet"
        }`,
        body,
        href: dayPath(inv.event.id),
        email: true,
      });
    }

    sent += 1;
  }
  return sent;
}

/** Files uploaded to the health log and never attached to anything. */
async function sweepHealthOrphans(now: Date): Promise<number> {
  const old = await prisma.healthFile.findMany({
    where: { entryId: null, createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) } },
    select: { id: true, url: true },
    take: 200,
  });
  if (old.length === 0) return 0;
  await removeFromStorage(old.map((f) => f.url));
  await prisma.healthFile.deleteMany({ where: { id: { in: old.map((f) => f.id) } } });
  return old.length;
}
