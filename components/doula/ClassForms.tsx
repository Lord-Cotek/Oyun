"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AUDIENCES } from "@/lib/doula-lessons";
import { cancelClass, createClass, inviteToClass, updateClass } from "@/app/doula/classes/actions";

const input = "prose-serif-sm w-full rounded-lg border border-border bg-bg px-4 py-3 text-ink focus:border-accent focus:outline-none";
const label = "eyebrow mb-2 block text-muted";
const btn = "inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-50";

export type ClassDraft = {
  title: string;
  about: string;
  startsLocal: string;
  minutes: string;
  place: string;
  onlineUrl: string;
  capacity: string;
  faith: boolean;
  audience: string;
  showNames: boolean;
};
const EMPTY: ClassDraft = { title: "", about: "", startsLocal: "", minutes: "90", place: "", onlineUrl: "", capacity: "", faith: false, audience: "BOTH", showNames: false };

/**
 * A class, new or changed. The time is on her clock: `tz` is the zone Oyun
 * knows for her, or, if it doesn't yet, her browser's.
 */
export function ClassForm({ id, initial, tz }: { id?: string; initial?: Partial<ClassDraft>; tz: string | null }) {
  const router = useRouter();
  const [d, setD] = useState<ClassDraft>({ ...EMPTY, ...initial });
  const [zone, setZone] = useState<string | null>(tz);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!tz) setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  }, [tz]);
  const set = <K extends keyof ClassDraft>(k: K, v: ClassDraft[K]) => {
    setSaid(null);
    setD((x) => ({ ...x, [k]: v }));
  };
  return (
    <div className="space-y-4">
      <label className="block">
        <span className={label}>Name</span>
        <input id="class-title" value={d.title} maxLength={140} onChange={(e) => set("title", e.target.value)} placeholder="Birth preparation, evening one" className={input} />
      </label>
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <label className="block">
          <span className={label}>Date and time</span>
          <input id="class-when" type="datetime-local" value={d.startsLocal} onChange={(e) => set("startsLocal", e.target.value)} className={input} />
          {zone && <span className="mt-1 block font-mono text-[0.6875rem] text-muted">Your time ({zone.replace(/_/g, " ")}). Each family sees it in theirs.</span>}
        </label>
        <label className="block">
          <span className={label}>Minutes</span>
          <input id="class-minutes" type="number" min={15} max={480} step={15} value={d.minutes} onChange={(e) => set("minutes", e.target.value)} className={`${input} sm:w-28`} />
        </label>
      </div>
      <label className="block">
        <span className={label}>Where (leave empty if online only)</span>
        <input id="class-place" value={d.place} maxLength={300} onChange={(e) => set("place", e.target.value)} placeholder="The studio, 12 High Street" className={input} />
      </label>
      <label className="block">
        <span className={label}>Meeting link (optional)</span>
        <input id="class-link" value={d.onlineUrl} onChange={(e) => set("onlineUrl", e.target.value)} placeholder="https://" className={input} />
        <span className="mt-1 block prose-serif-xs text-muted">Shown only to the families you invite.</span>
      </label>
      <label className="block">
        <span className={label}>About it (optional)</span>
        <textarea id="class-about" value={d.about} rows={4} maxLength={4000} onChange={(e) => set("about", e.target.value)} placeholder="What we will cover, what to bring." className={input} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Places, in people (optional)</span>
          <input id="class-capacity" type="number" min={1} max={500} value={d.capacity} onChange={(e) => set("capacity", e.target.value)} placeholder="No limit" className={input} />
        </label>
        <label className="block">
          <span className={label}>Who it is for</span>
          <select id="class-audience" value={d.audience} onChange={(e) => set("audience", e.target.value)} className={input}>
            {AUDIENCES.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-3 py-3">
        <input id="class-names" type="checkbox" checked={d.showNames} onChange={(e) => set("showNames", e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
        <span>
          <span className="block prose-serif-sm text-ink">Let families see who else is coming</span>
          <span className="block prose-serif-xs text-muted">First names only. Off, each family sees just how many are going.</span>
        </span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-3 py-3">
        <input id="class-faith" type="checkbox" checked={d.faith} onChange={(e) => set("faith", e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
        <span>
          <span className="block prose-serif-sm text-ink">Includes faith content</span>
          <span className="block prose-serif-xs text-muted">Labelled for families who chose Oyun without religious content.</span>
        </span>
      </label>
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending}
          className={btn}
          onClick={() =>
            start(async () => {
              setError(null);
              const payload = { ...d, tz: zone ?? undefined, capacity: d.capacity || null };
              const r = id ? await updateClass(id, payload) : await createClass(payload);
              if (!r.ok) return setError(r.error ?? "That didn’t save.");
              if (!id && r.id) return router.push(`/doula/classes/${r.id}`);
              setSaid(r.message ?? "Saved.");
              router.refresh();
            })
          }
        >
          {pending ? "Saving…" : id ? "Save changes" : "Make the class"}
        </button>
        {said && <span className="prose-serif-xs text-accent" role="status">{said}</span>}
      </div>
    </div>
  );
}

export function InviteToClass({ classId, families }: { classId: string; families: { linkId: string; name: string }[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      {families.length === 0 ? (
        <p className="prose-serif-xs text-muted">Every family you work with is invited.</p>
      ) : (
        <>
          <ul className="divide-y divide-border/60 rounded-xl border border-border bg-bg/40">
            {families.map((f) => (
              <li key={f.linkId} className="px-3 py-2">
                <label className="flex min-h-9 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={picked.includes(f.linkId)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, f.linkId] : p.filter((x) => x !== f.linkId)))}
                    className="h-5 w-5 accent-[var(--accent)]"
                  />
                  <span className="prose-serif-sm text-ink">{f.name}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={pending || !picked.length}
              className={btn}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const r = await inviteToClass(classId, picked);
                  if (!r.ok) return setError(r.error ?? "That didn’t send.");
                  setSaid(r.message ?? "Invited.");
                  setPicked([]);
                  router.refresh();
                })
              }
            >
              {picked.length ? `Invite ${picked.length}` : "Choose families"}
            </button>
            <button type="button" onClick={() => setPicked(families.map((f) => f.linkId))} className="tap font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4">
              All of them
            </button>
          </div>
        </>
      )}
      {error && <p className="font-mono text-xs text-negative">{error}</p>}
      {said && <p className="prose-serif-xs text-accent" role="status">{said}</p>}
    </div>
  );
}

export function CancelClass({ classId }: { classId: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className="py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-negative">
        Cancel the class
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-3">
      <span className="prose-serif-xs text-ink">Cancel it and tell the families?</span>
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => { await cancelClass(classId); router.refresh(); })}
        className="inline-flex min-h-9 items-center rounded-lg border border-negative/60 px-3 font-mono text-xs text-negative"
      >
        Yes, cancel it
      </button>
      <button type="button" onClick={() => setSure(false)} className="tap font-mono text-xs text-muted underline underline-offset-4">
        Keep it
      </button>
    </span>
  );
}
