"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { remindMoodRecheck } from "@/app/health/mood/actions";
import { HELPLINE_DIRECTORY } from "@/lib/when-to-call";
import type { MoodLevel } from "@/lib/mood-check";

/**
 * Under a result where health services ask to hear about it ("talk" or
 * "soon"): who to talk to, and an offer to take the check again in a week.
 * The scoring and the words above it are lib/mood-check.ts's and are not
 * changed here; this only makes the next step easy to take.
 */
export function MoodFollowUp({ level, partnerName }: { level: MoodLevel; partnerName?: string | null }) {
  const [on, setOn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (level !== "talk" && level !== "soon") return null;

  return (
    <section className="mt-4 rounded-2xl border border-border bg-surface p-5" aria-labelledby="mood-next" data-testid="mood-follow-up">
      <h3 id="mood-next" className="font-serif text-lg text-ink">
        Who to talk to
      </h3>
      <ul className="mt-2 space-y-1.5">
        <li className="prose-serif-sm text-ink">
          Your midwife, doctor or health visitor{level === "soon" ? ", this week" : ""}. Showing them this result is an easy way to begin.
        </li>
        <li className="prose-serif-sm text-ink">{partnerName ? `${partnerName}, or` : "Your partner, or"} somebody you trust. Saying it out loud once makes the next time easier.</li>
        <li className="prose-serif-sm text-ink">
          If it is ever more than you can carry,{" "}
          <Link href="/health/when-to-call" className="text-accent underline underline-offset-4">
            When to call
          </Link>{" "}
          and{" "}
          <a href={HELPLINE_DIRECTORY.href} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-4">
            {HELPLINE_DIRECTORY.label}
          </a>
          .
        </li>
      </ul>
      <div className="mt-4 border-t border-border/70 pt-3">
        {on ? (
          <p className="prose-serif-sm text-muted" role="status">
            We will remind you on the morning of{" "}
            {new Date(`${on}T12:00:00.000Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}. The
            reminder will not say what it is for.
          </p>
        ) : (
          <>
            <p className="prose-serif-sm text-ink">Would it help to take this again in a week, to see whether it has shifted?</p>
            {error && <p className="mt-2 prose-serif-xs text-negative">{error}</p>}
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await remindMoodRecheck();
                  if (res.ok) setOn(res.on);
                  else setError(res.error);
                })
              }
              className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-accent/60 px-4 font-mono text-xs text-accent hover:bg-accent/[0.06] disabled:opacity-60"
            >
              Remind me in a week
            </button>
          </>
        )}
      </div>
    </section>
  );
}
