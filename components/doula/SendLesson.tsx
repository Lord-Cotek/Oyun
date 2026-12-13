"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setLessonArchived, sendLesson } from "@/app/doula/library/actions";

export type SendFamily = { linkId: string; name: string; has: boolean; done: boolean };

/** Send a lesson to some of her families, with a word if she likes. */
export function SendLesson({ lessonId, families }: { lessonId: string; families: SendFamily[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (families.length === 0) return <p className="prose-serif-xs text-muted">Once a family joins you, you can send this to them here.</p>;
  const waiting = families.filter((f) => !f.has);
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border/60 rounded-xl border border-border bg-bg/40">
        {families.map((f) => (
          <li key={f.linkId} className="flex items-center justify-between gap-3 px-3 py-2">
            {f.has ? (
              <span className="prose-serif-sm text-ink">{f.name}</span>
            ) : (
              <label className="flex min-h-9 cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={picked.includes(f.linkId)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, f.linkId] : p.filter((x) => x !== f.linkId)))}
                  className="h-5 w-5 accent-[var(--accent)]"
                />
                <span className="prose-serif-sm text-ink">{f.name}</span>
              </label>
            )}
            <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">{f.has ? (f.done ? "✓ Done" : "Sent") : ""}</span>
          </li>
        ))}
      </ul>
      {waiting.length > 0 && (
        <>
          <label className="block">
            <span className="eyebrow mb-2 block text-muted">A word with it (optional)</span>
            <textarea id="send-note" value={note} maxLength={600} rows={2} onChange={(e) => setNote(e.target.value)} className="prose-serif-sm w-full rounded-lg border border-border bg-bg px-4 py-3 text-ink focus:border-accent focus:outline-none" />
          </label>
          {error && <p className="font-mono text-xs text-negative">{error}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={pending || picked.length === 0}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const r = await sendLesson({ lessonId, linkIds: picked, note });
                  if (!r.ok) return setError(r.error ?? "That didn’t send.");
                  setSaid(r.message ?? "Sent.");
                  setPicked([]);
                  setNote("");
                  router.refresh();
                })
              }
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-50"
            >
              {picked.length ? `Send to ${picked.length}` : "Choose families"}
            </button>
            <button type="button" onClick={() => setPicked(waiting.map((f) => f.linkId))} className="tap font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4">
              All who don&rsquo;t have it
            </button>
          </div>
        </>
      )}
      {said && <p className="prose-serif-xs text-accent" role="status">{said}</p>}
    </div>
  );
}

export function ArchiveLesson({ lessonId, archived }: { lessonId: string; archived: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(async () => { await setLessonArchived(lessonId, !archived); router.refresh(); })}
      className="py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-ink"
    >
      {archived ? "Bring it back" : "Put away"}
    </button>
  );
}
