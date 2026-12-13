"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteVisit, saveVisit } from "@/app/doula/talk-actions";

/** A visit note, new or changed: the day, the note, and whether the family may read it. */
export function VisitForm({ linkId, id, day: d0, body: b0, shared: s0, today }: { linkId: string; id?: string; day?: string; body?: string; shared?: boolean; today: string }) {
  const router = useRouter();
  const [day, setDay] = useState(d0 ?? today);
  const [body, setBody] = useState(b0 ?? "");
  const [share, setShare] = useState(!!s0);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const key = id ?? "new";
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="eyebrow mb-2 block text-muted">Day of the visit</span>
        <input id={`visit-day-${key}`} type="date" value={day} onChange={(e) => (setDay(e.target.value), setSaid(null))} className="rounded-lg border border-border bg-bg px-3 py-2.5 font-mono text-sm text-ink" />
      </label>
      <label className="block">
        <span className="eyebrow mb-2 block text-muted">Note</span>
        <textarea
          id={`visit-body-${key}`}
          value={body}
          rows={5}
          maxLength={6000}
          onChange={(e) => (setBody(e.target.value), setSaid(null))}
          placeholder="How she and the baby are doing, what you talked about, what to follow up."
          className="prose-serif-sm w-full rounded-lg border border-border bg-bg px-4 py-3 text-ink focus:border-accent focus:outline-none"
        />
      </label>
      <label className="flex cursor-pointer items-start gap-3">
        <input id={`visit-share-${key}`} type="checkbox" checked={share} onChange={(e) => (setShare(e.target.checked), setSaid(null))} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
        <span className="prose-serif-sm text-ink">
          Share with the family
          <span className="block prose-serif-xs text-muted">Off, it is your note only.</span>
        </span>
      </label>
      {error && <p className="font-mono text-xs text-negative">{error}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await saveVisit({ linkId, id, day, body, share });
              if (!r.ok) return setError(r.error ?? "That didn’t save.");
              setSaid(r.message ?? "Saved.");
              if (!id) setBody("");
              router.refresh();
            })
          }
          className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-50"
        >
          {id ? "Save note" : "Add note"}
        </button>
        {id && (
          <button
            type="button"
            disabled={pending}
            onClick={() => start(async () => { await deleteVisit(linkId, id); router.refresh(); })}
            className="py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-negative"
          >
            Delete
          </button>
        )}
        {said && <span className="prose-serif-xs text-accent" role="status">{said}</span>}
      </div>
    </div>
  );
}
