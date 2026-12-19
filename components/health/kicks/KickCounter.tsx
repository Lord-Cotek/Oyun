"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { saveReading } from "@/app/health/log/actions";

/**
 * Tap to count, with a clock — and, at the end, "10 movements in 23
 * minutes", saved as a movements reading through the log's own save
 * (valueA the count, valueB the minutes, and "fewer than usual" if she
 * ticks it). The clock keeps running if the screen sleeps, because it is
 * worked out from when she started rather than counted second by second.
 */
export function KickCounter() {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [count, setCount] = useState(0);
  // When the tenth came, for the "10 movements in N minutes" many clinics ask about.
  const [tenAt, setTenAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [done, setDone] = useState<{ count: number; minutes: number } | null>(null);
  const [fewer, setFewer] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  const sec = startedAt === null ? 0 : Math.max(0, Math.round((now - startedAt) / 1000));
  const clock = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

  function finish() {
    setDone({ count, minutes: Math.max(1, Math.round(sec / 60)) });
    setStartedAt(null);
  }

  function save() {
    if (!done) return;
    setError(null);
    start(async () => {
      const res = await saveReading({
        kind: "MOVEMENTS",
        takenAt: new Date().toISOString(),
        a: done.count,
        b: done.minutes,
        detail: fewer ? { fewer: true } : {},
        note: "",
      });
      if (!res.ok) setError(res.error);
      else setSaved(true);
    });
  }

  function again() {
    setDone(null);
    setSaved(false);
    setFewer(false);
    setCount(0);
    setTenAt(null);
  }

  if (done) {
    return (
      <div className="mt-6 rounded-2xl border border-border bg-surface p-5" data-testid="kick-done">
        <p className="font-serif text-2xl text-ink">
          {done.count} movement{done.count === 1 ? "" : "s"} in {done.minutes} minute{done.minutes === 1 ? "" : "s"}
        </p>
        {!saved ? (
          <>
            <label className="mt-4 flex min-h-11 items-center gap-3 prose-serif-sm text-ink">
              <input type="checkbox" checked={fewer} onChange={(e) => setFewer(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
              Fewer than usual for this baby
            </label>
            {fewer && (
              <p className="mt-2 rounded-xl border border-negative/50 bg-negative/[0.05] p-3 prose-serif-sm text-ink">
                Please ring your midwife, doctor or maternity unit now rather than waiting.{" "}
                <Link href="/health/when-to-call" className="text-negative underline underline-offset-4">
                  When to call
                </Link>
              </p>
            )}
            {error && <p className="mt-3 prose-serif-xs text-negative">{error}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={save}
                disabled={pending}
                className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-sm text-on-accent disabled:opacity-60"
              >
                {pending ? "Keeping…" : "Keep it in the log"}
              </button>
              <button type="button" onClick={again} className="inline-flex min-h-11 items-center rounded-lg px-3 font-mono text-sm text-muted hover:text-ink">
                Let it go
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 prose-serif-sm text-muted" role="status">
              Kept in the health log.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/health/log" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-sm text-ink hover:border-accent hover:text-accent">
                Open the log
              </Link>
              <button type="button" onClick={again} className="inline-flex min-h-11 items-center rounded-lg px-3 font-mono text-sm text-muted hover:text-ink">
                Count again
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (startedAt === null) {
    return (
      <button
        type="button"
        onClick={() => {
          setCount(0);
          setTenAt(null);
          setStartedAt(Date.now());
        }}
        className="mt-6 inline-flex min-h-[5rem] w-full items-center justify-center rounded-2xl border border-accent/60 font-serif text-xl text-accent hover:bg-accent/[0.06]"
        data-testid="kick-start"
      >
        Start counting
      </button>
    );
  }

  return (
    <div className="mt-6 rounded-2xl border border-accent/40 bg-accent/[0.05] p-5" data-testid="kick-counting">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-serif text-5xl tabular-nums text-ink" aria-live="polite">
          {count}
        </p>
        <p className="font-mono text-lg tabular-nums text-muted" aria-label={`${Math.floor(sec / 60)} minutes ${sec % 60} seconds`}>
          {clock}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          setCount(count + 1);
          if (count + 1 === 10 && tenAt === null) setTenAt(Date.now());
        }}
        className="mt-4 inline-flex min-h-[9rem] w-full select-none items-center justify-center rounded-2xl bg-accent font-serif text-2xl text-on-accent active:opacity-90"
        data-testid="kick-tap"
      >
        Felt one
      </button>
      {tenAt !== null && startedAt !== null && (
        <p className="mt-3 prose-serif-sm text-ink" role="status">
          10 movements in {Math.max(1, Math.round((tenAt - startedAt) / 60_000))} minute{Math.round((tenAt - startedAt) / 60_000) > 1 ? "s" : ""}.
        </p>
      )}
      <div className="mt-3 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setCount((c) => Math.max(0, c - 1))}
          className="inline-flex min-h-11 items-center px-2 font-mono text-xs text-muted underline underline-offset-4 hover:text-ink"
        >
          Take one off
        </button>
        <button
          type="button"
          onClick={finish}
          className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent hover:text-accent"
        >
          Done
        </button>
      </div>
    </div>
  );
}
