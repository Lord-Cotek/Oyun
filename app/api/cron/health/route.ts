import { NextResponse } from "next/server";
import { isOn } from "@/lib/flags";
import { recordRun } from "@/lib/cron-run";
import { sendHealthReminders } from "@/lib/health-reminders";
import { sendFamilyNotices } from "@/lib/family-notices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Health log reminders, every 15 minutes: each medicine dose within a few
 * minutes of its time, and the reading times she chose. See
 * lib/health-reminders.ts.
 *
 * Also the notices that belong to each person's own morning, in their own
 * time zone: a jab tomorrow, "N months today", her wellbeing after the
 * birth, a test's window opening, and an appointment a week ahead or the day
 * before. See lib/family-notices.ts. Not behind the health log's switch:
 * turning dose reminders off must not silence tomorrow's jab.
 *
 * Oyun's own job — the hourly morning job is shared with Ìdílé, which has
 * no health log.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authz = req.headers.get("authorization");
  if (!secret || authz !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await recordRun("health", maxDuration, async () => {
    const family = await sendFamilyNotices().catch((e) => ({ error: String(e).slice(0, 200) }));
    if (!(await isOn("health-reminders"))) return { skipped: "health reminders are switched off", family };
    return { ...(await sendHealthReminders()), family };
  });
  return NextResponse.json({ ok: true, ...result });
}
