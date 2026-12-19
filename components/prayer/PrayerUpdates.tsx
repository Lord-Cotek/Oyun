"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addPrayerUpdate, deletePrayerUpdate } from "@/app/prayer/actions";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { ConfirmButton } from "@/components/ui/Confirm";
import { PRAYER_WORD_MAX } from "@/lib/prayer-wall-words";
import type { PrayerUpdateView } from "@/lib/prayer-wall";

/**
 * The conversation under a prayer request: a short word from anyone in the
 * circle, and news from whoever asked. In the order they were written, so
 * "the scan is on Thursday" sits above "it went well".
 */
export function PrayerUpdates({
  requestId,
  items,
  isAuthor,
  answered,
  general = false,
}: {
  requestId: string;
  items: PrayerUpdateView[];
  isAuthor: boolean;
  answered: boolean;
  general?: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      const r = await addPrayerUpdate(fd).catch(() => ({ ok: false as const, error: "That didn't send. Try again?" }));
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setText("");
      router.refresh();
    });
  }

  return (
    <section className="mt-6" aria-labelledby="prayer-words">
      <Eyebrow className="mb-3">
        <span id="prayer-words">{isAuthor ? "Words and your news" : "Words and news"}</span>
      </Eyebrow>

      {items.length === 0 ? (
        <p className="prose-serif-xs text-muted">
          {isAuthor
            ? "Nothing written yet. When something changes, tell the people who prayed — they will want to know."
            : general
              ? "Nothing written yet. A line to say you're with them goes a long way."
              : "Nothing written yet. A line to say you're praying goes a long way."}
        </p>
      ) : (
        <ol className="space-y-3">
          {items.map((u) => (
            <li
              key={u.id}
              id={`update-${u.id}`}
              className={`notif-target rounded-xl border p-4 ${
                u.kind === "UPDATE" ? "border-accent/30 bg-accent/[0.06]" : "border-border bg-surface"
              }`}
            >
              {u.kind === "UPDATE" && <p className="eyebrow mb-1 text-muted">News</p>}
              <p className="whitespace-pre-wrap prose-serif-xs text-ink">{u.text}</p>
              <div className="mt-2 flex items-center justify-between gap-3">
                <p className="font-mono text-xs uppercase tracking-widest text-muted" suppressHydrationWarning>
                  {u.authorName} ·{" "}
                  {new Date(u.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </p>
                {u.mine && (
                  <ConfirmButton
                    describe={u.kind === "UPDATE" ? "your news" : "your word"}
                    press="none"
                    onConfirm={async () => {
                      await deletePrayerUpdate(u.id);
                      router.refresh();
                    }}
                    className="tap font-mono text-xs text-muted underline-offset-2 hover:text-negative hover:underline"
                  />
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      <form ref={form} onSubmit={submit} className="mt-4">
        <input type="hidden" name="requestId" value={requestId} />
        <label htmlFor="prayer-word" className="block font-mono text-xs text-muted">
          {isAuthor
            ? answered
              ? "Add how it turned out"
              : "Share news with everyone who prayed"
            : "Add a short word for them"}
        </label>
        <textarea
          id="prayer-word"
          name="text"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, PRAYER_WORD_MAX))}
          maxLength={PRAYER_WORD_MAX}
          rows={3}
          className="mt-1.5 w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 font-serif text-base text-ink focus:border-accent focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="font-mono text-[0.6875rem] text-muted">
            {text.length}/{PRAYER_WORD_MAX}
          </span>
          <button
            type="submit"
            disabled={pending || !text.trim()}
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 py-2 font-mono text-sm text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-50"
          >
            {pending ? "Sending…" : isAuthor ? "Share news" : "Send word"}
          </button>
        </div>
        {error && (
          <p role="status" className="mt-2 font-mono text-xs text-negative">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
