import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { isHousehold } from "@/lib/roles";
import { logAccess } from "@/lib/health-log-db";
import { gestationOn } from "@/lib/health-log";
import { SiteHeader } from "@/components/SiteHeader";
import { PageHero } from "@/components/ui/PageHero";
import { HealthTabs } from "@/components/health/HealthTabs";
import { KickCounter } from "@/components/health/kicks/KickCounter";

export const metadata: Metadata = {
  title: "Count the movements",
  description: "Tap for each movement felt, with a clock beside it.",
  robots: { index: false },
};

/**
 * The kick counter: one big button and a clock. What it saves is an ordinary
 * movements reading in the health log (app/health/log/actions.ts), so the
 * count sits with everything else her doctor sees. No number to reach: what
 * matters is a change from what is usual for this baby, and the way out of
 * this page when that is so is When to call.
 */
export default async function KicksPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/health/kicks");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  if (!isHousehold(active.role)) redirect("/journey");
  const a = await logAccess(session.user.id, active.journey.id);
  if (!a) redirect("/health/log");
  const ga = a.journeyActive ? gestationOn(a.dueDate, new Date()) : null;
  const pregnant = !!ga && ga.week <= 42;

  return (
    <>
      <SiteHeader active="health" />
      <main className="mx-auto max-w-3xl px-6 pb-14">
        <PageHero
          eyebrow="Health"
          title="Count the movements."
          lede="Lie on your side, somewhere quiet, and tap each time you feel the baby move. Stop whenever you like; the count and the minutes are kept in the health log."
          compact
        />
        <HealthTabs active="log" />
        {pregnant ? (
          <KickCounter />
        ) : (
          <p className="mt-6 max-w-prose prose-serif-sm text-muted">The movement counter is for the weeks of pregnancy.</p>
        )}
        <div className="mt-8 space-y-2 border-t border-border pt-4">
          <p className="max-w-prose prose-serif-sm text-ink">
            If the baby is moving less than usual, or the pattern has changed, do not wait until tomorrow and do not rely on a count:
            ring your midwife, doctor or maternity unit now.{" "}
            <Link href="/health/when-to-call" className="text-negative underline underline-offset-4">
              When to call
            </Link>
          </p>
          <p className="max-w-prose prose-serif-xs text-muted">
            There is no number of movements that is right for every baby, and health services do not agree on one. What matters is what is
            usual for yours. Check with your doctor, midwife or clinic about how they would like you to keep track.
          </p>
        </div>
      </main>
    </>
  );
}
