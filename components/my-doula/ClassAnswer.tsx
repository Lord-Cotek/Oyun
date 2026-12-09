"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { answerClass } from "@/app/my-doula/actions";

/** Going, or not — and how many of you. Either of them can answer for the family. */
export function ClassAnswer({ classId, answer, people, max }: { classId: string; answer: string | null; people: number; max: number }) {
  const router = useRouter();
  const [n, setN] = useState(people || 1);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = (a: "YES" | "NO") =>
    start(async () => {
      setError(null);
      const r = await answerClass(classId, a, n);
      if (!r.ok) return setError(r.error ?? "That didn’t save.");
      router.refresh();
    });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => send("YES")}
          aria-pressed={answer === "YES"}
          className={`inline-flex min-h-11 items-center rounded-lg px-4 font-mono text-xs ${answer === "YES" ? "bg-accent text-on-accent" : "border border-accent/60 text-accent"}`}
        >
          {answer === "YES" ? "✓ Going" : "We’re going"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => send("NO")}
          aria-pressed={answer === "NO"}
          className={`inline-flex min-h-11 items-center rounded-lg px-4 font-mono text-xs ${answer === "NO" ? "bg-ink/80 text-bg" : "border border-border text-muted"}`}
        >
          {answer === "NO" ? "Can’t make it" : "Can’t make it"}
        </button>
        <label className="flex items-center gap-2 font-mono text-xs text-muted">
          <select
            aria-label="How many of you"
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
            className="rounded-lg border border-border bg-bg px-2 py-2 font-mono text-xs text-ink"
          >
            {Array.from({ length: max }, (_, i) => i + 1).map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
          {n === 1 ? "person" : "people"}
        </label>
      </div>
      {answer === "YES" && n !== people && <p className="prose-serif-xs text-muted">Tap &ldquo;Going&rdquo; again to change the number.</p>}
      {error && <p className="font-mono text-xs text-negative">{error}</p>}
    </div>
  );
}
