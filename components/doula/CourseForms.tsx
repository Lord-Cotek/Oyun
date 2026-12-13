"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { OUTLINES, RELEASES } from "@/lib/doula-courses";
import {
  addCourseItem,
  createCourse,
  enrolFamilies,
  removeCourseItem,
  setCourseArchived,
  setCourseItem,
  unenrolFamily,
  updateCourse,
} from "@/app/doula/courses/actions";

const input = "prose-serif-sm w-full rounded-lg border border-border bg-bg px-4 py-3 text-ink focus:border-accent focus:outline-none";
const label = "eyebrow mb-2 block text-muted";
const btn = "inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-50";
const quiet = "py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-ink";

/** A new course: blank, or from one of Oyun's starter outlines (headings only). */
export function NewCourse() {
  const router = useRouter();
  const [outline, setOutline] = useState<string>("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = OUTLINES.find((o) => o.key === outline);
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className={label}>Start from</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {[{ key: "", title: "A blank course", about: "Add lessons from your library." }, ...OUTLINES].map((o) => (
            <label
              key={o.key || "blank"}
              className={`cursor-pointer rounded-xl border px-4 py-3 ${outline === o.key ? "border-accent bg-accent/[0.06]" : "border-border"}`}
            >
              <input type="radio" name="course-outline" value={o.key} checked={outline === o.key} onChange={() => setOutline(o.key)} className="sr-only" />
              <span className="block font-serif text-lg text-ink">{o.title}</span>
              <span className="block prose-serif-xs text-muted">{o.about}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {chosen && (
        <div className="rounded-xl border border-dashed border-border p-4">
          <p className="prose-serif-xs text-muted">
            Oyun gives you the headings only — {chosen.items.length} lessons, each a draft for you to write in your own words. Nothing reaches a
            family until you mark it ready. Rename, re-time or remove any of them.
          </p>
          <ul className="mt-2 columns-1 gap-6 sm:columns-2">
            {chosen.items.map((i) => (
              <li key={i.title} className="prose-serif-xs text-ink">
                {i.title}
              </li>
            ))}
          </ul>
        </div>
      )}
      <label className="block">
        <span className={label}>Name</span>
        <input id="course-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder={chosen?.title ?? "Birth preparation with me"} className={input} />
      </label>
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <button
        type="button"
        disabled={pending}
        className={btn}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await createCourse({ title, outline });
            if (!r.ok || !r.id) return setError(r.error ?? "That didn’t save.");
            router.push(`/doula/courses/${r.id}`);
          })
        }
      >
        {pending ? "Making it…" : "Make the course"}
      </button>
    </div>
  );
}

export function CourseDetails({ id, title: t0, about: a0, archived }: { id: string; title: string; about: string; archived: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState(t0);
  const [about, setAbout] = useState(a0);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <label className="block">
        <span className={label}>Name</span>
        <input id="course-name" value={title} maxLength={140} onChange={(e) => (setTitle(e.target.value), setSaid(null))} className={input} />
      </label>
      <label className="block">
        <span className={label}>What it covers (families see this)</span>
        <textarea id="course-about" value={about} rows={3} maxLength={2000} onChange={(e) => (setAbout(e.target.value), setSaid(null))} className={input} />
      </label>
      {error && <p className="font-mono text-xs text-negative">{error}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={pending}
          className={btn}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await updateCourse(id, { title, about });
              if (!r.ok) return setError(r.error ?? "That didn’t save.");
              setSaid("Saved.");
              router.refresh();
            })
          }
        >
          Save
        </button>
        <button type="button" className={quiet} disabled={pending} onClick={() => start(async () => { await setCourseArchived(id, !archived); router.refresh(); })}>
          {archived ? "Bring it back" : "Put the course away"}
        </button>
        {said && <span className="prose-serif-xs text-accent" role="status">{said}</span>}
      </div>
    </div>
  );
}

/** When one lesson reaches families. */
export function ItemTiming({ itemId, release, releaseAt }: { itemId: string; release: string; releaseAt: number | null }) {
  const router = useRouter();
  const [r, setR] = useState(release);
  const [at, setAt] = useState<string>(releaseAt == null ? "" : String(releaseAt));
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const save = (nr: string, nat: string) =>
    start(async () => {
      await setCourseItem(itemId, { release: nr, releaseAt: nat });
      setDirty(false);
      router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="When it reaches families"
        value={r}
        onChange={(e) => {
          const v = e.target.value;
          const nat = v === "WEEK" ? at || "30" : v === "BIRTH" ? at && Number(at) <= 104 ? at : "0" : "";
          setR(v);
          setAt(nat);
          save(v, nat);
        }}
        className="rounded-lg border border-border bg-bg px-2 py-2 font-mono text-xs text-ink"
      >
        {RELEASES.map((x) => (
          <option key={x.key} value={x.key}>
            {x.label}
          </option>
        ))}
      </select>
      {r !== "NOW" && (
        <>
          <input
            aria-label={r === "WEEK" ? "Week of pregnancy" : "Weeks after birth"}
            type="number"
            inputMode="numeric"
            min={r === "WEEK" ? 4 : 0}
            max={r === "WEEK" ? 42 : 104}
            value={at}
            onChange={(e) => (setAt(e.target.value), setDirty(true))}
            onBlur={() => dirty && save(r, at)}
            className="w-16 rounded-lg border border-border bg-bg px-2 py-2 font-mono text-xs text-ink"
          />
          <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">{r === "WEEK" ? "week" : "weeks after"}</span>
        </>
      )}
      {pending && <span className="font-mono text-[0.6875rem] text-muted">Saving…</span>}
    </div>
  );
}

export function RemoveItem({ itemId }: { itemId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className={quiet} disabled={pending} onClick={() => start(async () => { await removeCourseItem(itemId); router.refresh(); })}>
      Take out
    </button>
  );
}

export function AddLesson({ courseId, lessons }: { courseId: string; lessons: { id: string; title: string }[] }) {
  const router = useRouter();
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!lessons.length) return <p className="prose-serif-xs text-muted">Every lesson in your library is already in this course.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select id="add-lesson" value={pick} onChange={(e) => setPick(e.target.value)} className="min-w-0 max-w-full rounded-lg border border-border bg-bg px-3 py-2.5 prose-serif-sm text-ink">
        <option value="">Choose a lesson from your library…</option>
        {lessons.map((l) => (
          <option key={l.id} value={l.id}>
            {l.title}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!pick || pending}
        className={btn}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await addCourseItem(courseId, pick);
            if (!r.ok) return setError(r.error ?? "That didn’t add.");
            setPick("");
            router.refresh();
          })
        }
      >
        Add
      </button>
      {error && <p className="w-full font-mono text-xs text-negative">{error}</p>}
    </div>
  );
}

export function EnrolFamilies({ courseId, families }: { courseId: string; families: { linkId: string; name: string; on: boolean; got: number }[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!families.length) return <p className="prose-serif-xs text-muted">Once a family joins you, you can add them here.</p>;
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border/60 rounded-xl border border-border bg-bg/40">
        {families.map((f) => (
          <li key={f.linkId} className="flex items-center justify-between gap-3 px-3 py-2">
            {f.on ? (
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
            {f.on && (
              <span className="flex items-center gap-3">
                <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">{f.got} so far</span>
                <button
                  type="button"
                  className={quiet}
                  disabled={pending}
                  onClick={() => start(async () => { await unenrolFamily(courseId, f.linkId); router.refresh(); })}
                >
                  Take off
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="font-mono text-xs text-negative">{error}</p>}
      {families.some((f) => !f.on) && (
        <button
          type="button"
          disabled={pending || !picked.length}
          className={btn}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await enrolFamilies(courseId, picked);
              if (!r.ok) return setError(r.error ?? "That didn’t work.");
              setSaid(r.message ?? "Added.");
              setPicked([]);
              router.refresh();
            })
          }
        >
          {picked.length ? `Add ${picked.length} to the course` : "Choose families"}
        </button>
      )}
      {said && <p className="prose-serif-xs text-accent" role="status">{said}</p>}
    </div>
  );
}
