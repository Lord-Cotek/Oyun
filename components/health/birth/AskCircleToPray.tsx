"use client";

import { useState, useTransition } from "react";
import { askCircleToPray } from "@/app/health/birth/timer/actions";

/**
 * "Ask my circle to pray" on the contraction timer. Nothing goes to the
 * circle unless this is ticked: labour is hers to announce. Her husband is
 * told when the timer starts whether or not she ticks it.
 */
export function AskCircleToPray({ general = false }: { general?: boolean }) {
  const [asked, setAsked] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          checked={asked}
          disabled={pending || asked}
          onChange={() => {
            setAsked(true);
            setSaid(null);
            start(async () => {
              const r = await askCircleToPray().catch(() => ({ ok: false as const, error: "That didn't send. Try again?" }));
              if (!r.ok) {
                setAsked(false);
                setFailed(true);
                setSaid(r.error);
                return;
              }
              setFailed(false);
              setSaid(
                r.already
                  ? "Your circle was already asked today."
                  : r.told > 0
                    ? `${r.told} in your circle ${r.told === 1 ? "has" : "have"} been asked.`
                    : "There's nobody in your circle yet to ask.",
              );
            });
          }}
          className="h-5 w-5 accent-[var(--accent)]"
        />
        <span className="prose-serif-xs text-ink">
          {general ? "Let my circle know labour has begun" : "Ask my circle to pray"}
        </span>
      </label>
      <p className="mt-1 pl-8 font-mono text-xs text-muted">
        They are told labour has begun — nothing about the timings.
      </p>
      {said && (
        <p role="status" className={`mt-2 pl-8 font-mono text-xs ${failed ? "text-negative" : "text-accent"}`}>
          {said}
        </p>
      )}
    </div>
  );
}
