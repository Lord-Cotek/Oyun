"use client";

import { useState, useTransition } from "react";
import { setCircleSeesChild } from "@/app/circle/actions";

/**
 * The one switch that opens the children's pages to the wider circle — see
 * lib/child-access.ts. Off unless the parents turn it on; saying exactly what
 * the circle then gets, and what it never gets.
 */
export function CircleSeesChild({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            setError(null);
            setSaved(false);
            start(async () => {
              const r = await setCircleSeesChild(next).catch(() => ({ ok: false as const, error: "That didn’t save." }));
              if (r.ok) setSaved(true);
              else {
                setOn(!next);
                setError(r.error);
              }
            });
          }}
          className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--accent)]"
        />
        <span>
          <span className="block font-mono text-sm text-ink">
            Let the circle see the children&rsquo;s pages, firsts and year book
          </span>
          <span className="mt-1 block prose-serif-xs text-muted">
            Grandparents, family and friends here can then look at each child&rsquo;s page, the firsts and the
            year book, write a letter to the baby, and add a memory or a photo to a first. They cannot change or
            delete anything you kept, and they never see health, jabs, doctors or appointments. Their letters are
            read by the two of you and whoever wrote them. Off until you turn it on; turning it off closes it again
            at once.
          </span>
        </span>
      </label>
      <p className="mt-2 pl-7 font-mono text-xs text-muted" aria-live="polite">
        {error ? <span className="text-negative">{error}</span> : saved ? (on ? "Open to your circle." : "Just the two of you again.") : null}
      </p>
    </div>
  );
}
