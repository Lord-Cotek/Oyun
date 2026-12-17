import { setSpecialCare } from "@/app/journey/birth-actions";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { ageLabel, earlyArrival, weeksLabel } from "@/lib/birth";

/**
 * For the household only: a baby who came early, or who is in special care.
 *
 * Says what the calendar says, and nothing about health. Weeks at birth, the
 * baby's age, and the corrected age (counted from the due date) that many
 * families and clinicians use for an early baby's first two years.
 */
export function EarlyArrival({
  estimatedDueDate,
  birthDate,
  specialCare,
  plural,
}: {
  estimatedDueDate: Date | null;
  birthDate: Date;
  specialCare: boolean;
  plural: boolean;
}) {
  const early = earlyArrival(estimatedDueDate, birthDate);
  // A baby born at term can still need the neonatal unit, usually in the
  // first days; after a month the line would only be clutter.
  const firstMonth = Date.now() - birthDate.getTime() < 28 * 24 * 60 * 60 * 1000;
  if (!early && !specialCare && !firstMonth) return null;

  const dueLabel = estimatedDueDate?.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  // Born at term and not in special care: one quiet line, nothing more.
  if (!early && !specialCare) {
    return (
      <form
        action={setSpecialCare}
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-3"
      >
        <input type="hidden" name="on" value="1" />
        <p className="font-mono text-xs text-muted">
          In a neonatal unit? Note it here. Your circle won&rsquo;t see it.
        </p>
        <button
          type="submit"
          className="font-mono text-xs font-medium text-accent underline-offset-4 hover:underline"
        >
          Mark as in special care
        </button>
      </form>
    );
  }

  const they = plural ? "they" : "your little one";
  const They = plural ? "They" : "Your little one";

  return (
    <Card className="border-accent2/40 bg-accent2/[0.06]">
      <Eyebrow className="mb-3">{early ? "An early arrival" : "Special care"}</Eyebrow>

      {early && (
        <>
          <p className="font-serif text-xl leading-snug text-ink">
            Born at {weeksLabel(early.gestation.weeks, early.gestation.days)}.
          </p>
          {early.showCorrected && (
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-bg/50 p-4">
                <dt className="eyebrow mb-1 text-muted">Age</dt>
                <dd className="font-mono text-sm text-ink">{ageLabel(early.ageDays)}</dd>
              </div>
              <div className="rounded-xl border border-border bg-bg/50 p-4">
                <dt className="eyebrow mb-1 text-muted">Corrected age</dt>
                <dd className="font-mono text-sm text-ink">
                  {early.correctedDays < 0
                    ? `Starts on ${dueLabel}, the due date`
                    : ageLabel(early.correctedDays)}
                </dd>
              </div>
            </dl>
          )}
          {early.showCorrected && (
            <p className="mt-3 max-w-prose font-mono text-xs leading-relaxed text-muted">
              Corrected age is counted from the due date, and is often used for
              an early baby&rsquo;s milestones in the first two years.{" "}
              {They} will grow at their own pace; the
              people caring for {they} are the ones to ask about progress.
            </p>
          )}
        </>
      )}

      <div className={early ? "mt-5 border-t border-border pt-4" : ""}>
        {specialCare ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-sm text-ink">
              In special care. Your circle doesn&rsquo;t see this.
            </p>
            <form action={setSpecialCare}>
              <input type="hidden" name="on" value="0" />
              <button
                type="submit"
                className="rounded-lg bg-accent px-4 py-2 font-mono text-sm font-medium text-on-accent transition-colors hover:bg-accent-deep"
              >
                {plural ? "They're home" : "Baby is home"}
              </button>
            </form>
          </div>
        ) : (
          <form action={setSpecialCare} className="flex flex-wrap items-center justify-between gap-3">
            <input type="hidden" name="on" value="1" />
            <p className="font-mono text-xs text-muted">
              In a neonatal unit? Note it here. Your circle won&rsquo;t see it.
            </p>
            <button
              type="submit"
              className="font-mono text-xs font-medium text-accent underline-offset-4 hover:underline"
            >
              Mark as in special care
            </button>
          </form>
        )}
      </div>
    </Card>
  );
}
