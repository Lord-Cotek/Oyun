import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { isOn } from "@/lib/flags";
import { recordRun, type Budget } from "@/lib/cron-run";
import { localNow } from "@/lib/morning-send";
import { onceNotice } from "@/lib/once-notice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Remembrance days, after a loss.
 *
 * Two days come round that a grieving mother and father will feel whether or
 * not anybody says so: the day the baby was due, and a year from the day
 * they were lost. Silence on those days reads as forgetting. So each parent
 * is sent one gentle word on each, in their own voice — once (OnceNotice),
 * in the morning of their own day (hourly run, from nine o'clock where they
 * are), and not at all if they turned off the diary in Settings.
 *
 * Only the two parents: the circle is not told about the day from here. Only
 * a journey still marked as a loss; beginning again stops it.
 *
 * Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authz = req.headers.get("authorization");
  if (!secret || authz !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await isOn("remembrance"))) {
    return NextResponse.json({ skipped: "remembrance days are switched off" });
  }
  const result = await recordRun("remembrance", maxDuration, (budget) => runRemembrance(budget));
  return NextResponse.json({ ok: true, ...result });
}

const FROM_HOUR = 9;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function runRemembrance(budget: Budget, now = new Date()) {
  const journeys = await prisma.journey.findMany({
    where: { status: "LOSS", lossAt: { not: null } },
    select: {
      id: true,
      babyName: true,
      dueDate: true,
      originalDueDate: true,
      lossAt: true,
      memberships: {
        where: { role: { in: ["MOTHER", "PARTNER"] } },
        select: {
          user: {
            select: { id: true, voice: true, timeZone: true, notifyDiary: true, suspendedAt: true },
          },
        },
      },
    },
  });

  let sent = 0;
  every: for (const j of journeys) {
    const lossAt = j.lossAt!;
    // The day they were due, as it was before anything was changed.
    const due = j.originalDueDate ?? j.dueDate;
    const dueDay = ymd(due);
    const lossDay = ymd(lossAt);
    const anniversary = `${lossAt.getUTCFullYear() + 1}${lossDay.slice(4)}`;
    const name = j.babyName?.trim() || null;

    for (const m of j.memberships) {
      const u = m.user;
      if (u.suspendedAt || !u.notifyDiary) continue;
      if (budget.out()) {
        budget.stopped();
        break every;
      }
      const here = localNow(now, u.timeZone);
      if (here.hour < FROM_HOUR) continue;
      const today = ymd(here.day);

      // The due date only if it came after the loss: a loss after the due
      // date has no "would have been" day still to come.
      if (today === dueDay && dueDay > lossDay) {
        if (await onceNotice(u.id, `loss-due:${j.id}:${dueDay}`)) {
          await notify({ userId: u.id, type: "remembrance", ...dueWords(name), plain: dueWords(name, true), href: "/journey", journeyId: j.id });
          sent += 1;
        }
      }
      if (today === anniversary) {
        if (await onceNotice(u.id, `loss-year:${j.id}:${anniversary}`)) {
          await notify({ userId: u.id, type: "remembrance", ...yearWords(name), plain: yearWords(name, true), href: "/journey", journeyId: j.id });
          sent += 1;
        }
      }
    }
  }
  return { journeys: journeys.length, sent };
}

/** The day they were due. No exclamation, no instruction; only remembering. */
function dueWords(name: string | null, plain = false): { title: string; body: string } {
  return {
    title: name ? `Today was ${name}'s due date.` : "Today was your baby's due date.",
    body: plain
      ? "We remember with you today. You don't have to carry this day alone."
      : "We remember with you today. The Lord is near to the broken-hearted.",
  };
}

/** A year since the loss. */
function yearWords(name: string | null, plain = false): { title: string; body: string } {
  return {
    title: name ? `A year ago today, ${name}. Remembered and loved.` : "A year ago today. Remembered and loved.",
    body: plain
      ? "However today feels, it is allowed. Your words of remembrance are kept for you."
      : "However today feels, it is allowed. He has not forgotten, and neither have we.",
  };
}
