"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setLessonCheck, setLessonDone } from "@/app/my-doula/actions";

/** A checklist lesson's items, ticked for the family — either of them can. */
export function LessonChecklist({ lessonId, items, initial }: { lessonId: string; items: string[]; initial: string[] }) {
  const [on, setOn] = useState<string[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  return (
    <div className="max-w-prose">
      <p className="mb-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted" data-testid="check-count">
        {on.length} of {items.length} done
      </p>
      <ul className="divide-y divide-border/60">
        {items.map((it) => {
          const ticked = on.includes(it);
          return (
            <li key={it}>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                <input
                  type="checkbox"
                  checked={ticked}
                  onChange={(e) => {
                    const want = e.target.checked;
                    setOn((x) => (want ? [...x, it] : x.filter((y) => y !== it)));
                    start(async () => {
                      const r = await setLessonCheck(lessonId, it, want);
                      if (!r.ok) {
                        setError(r.error ?? "That didn’t save.");
                        setOn((x) => (want ? x.filter((y) => y !== it) : [...x, it]));
                      }
                    });
                  }}
                  className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
                <span className={`prose-serif-sm ${ticked ? "text-muted line-through" : "text-ink"}`}>{it}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {error && <p className="font-mono text-xs text-negative">{error}</p>}
    </div>
  );
}

export function MarkDone({ lessonId, done }: { lessonId: string; done: boolean }) {
  const router = useRouter();
  const [now, setNow] = useState(done);
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        const want = !now;
        setNow(want);
        start(async () => {
          const r = await setLessonDone(lessonId, want);
          if (!r.ok) setNow(!want);
          router.refresh();
        });
      }}
      className={`inline-flex min-h-11 items-center rounded-lg px-5 font-mono text-xs font-medium ${now ? "border border-border text-muted" : "bg-accent text-on-accent"}`}
    >
      {now ? "✓ Done — mark as not done" : "Mark as done"}
    </button>
  );
}
