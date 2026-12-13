"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { uploadToBlob } from "@/lib/blob-client";
import { AUDIENCES, LESSON_KINDS, mediaKind, type LessonKind } from "@/lib/doula-lessons";
import { createLesson, updateLesson } from "@/app/doula/library/actions";

const input =
  "prose-serif-sm w-full rounded-lg border border-border bg-bg px-4 py-3 text-ink placeholder:text-muted focus:border-accent focus:outline-none";
const label = "eyebrow mb-2 block text-muted";

export type LessonDraft = {
  title: string;
  kind: LessonKind;
  body: string;
  url: string;
  mediaUrl: string;
  imageUrl: string;
  checklist: string;
  faith: boolean;
  audience: string;
  draft: boolean;
};

const EMPTY: LessonDraft = { title: "", kind: "ARTICLE", body: "", url: "", mediaUrl: "", imageUrl: "", checklist: "", faith: false, audience: "BOTH", draft: false };

/** One file, uploaded to the app's storage as soon as it is picked. */
function Upload({
  accept,
  current,
  onDone,
  what,
  id,
}: {
  accept: string;
  current: string;
  onDone: (url: string) => void;
  what: string;
  id: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <input
        ref={ref}
        id={id}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          setError(null);
          try {
            const out = await uploadToBlob([f], "doula", { max: 1 });
            if (out.urls[0]) onDone(out.urls[0]);
            else setError("That did not upload. Please try again.");
          } catch (err) {
            setError((err as Error)?.message || "That did not upload. Please try again.");
          }
          setBusy(false);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => ref.current?.click()}
          className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent disabled:opacity-50"
        >
          {busy ? "Uploading…" : current ? `Choose another ${what}` : `Upload ${what}`}
        </button>
        {current && (
          <>
            <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-accent">✓ {what} added</span>
            <button type="button" onClick={() => onDone("")} className="tap font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4">
              Remove
            </button>
          </>
        )}
      </div>
      {error && <p className="mt-1 font-mono text-xs text-negative">{error}</p>}
    </div>
  );
}

/**
 * Making or changing a lesson — lib/doula-lessons.ts. The fields follow the
 * kind she picks; files go up as soon as they are chosen, so Save has nothing
 * to wait for.
 */
export function LessonEditor({ id, initial }: { id?: string; initial?: Partial<LessonDraft> }) {
  const router = useRouter();
  const [d, setD] = useState<LessonDraft>({ ...EMPTY, ...initial });
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof LessonDraft>(k: K, v: LessonDraft[K]) => {
    setSaid(null);
    setD((x) => ({ ...x, [k]: v }));
  };

  function save() {
    setError(null);
    setSaid(null);
    start(async () => {
      const payload = { ...d, checklist: d.checklist.split("\n") };
      const r = id ? await updateLesson(id, payload) : await createLesson(payload);
      if (!r.ok) return setError(r.error ?? "That didn’t save.");
      if (!id && r.id) {
        router.push(`/doula/library/${r.id}`);
        return;
      }
      setSaid(r.message ?? "Saved.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className={label}>What kind</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {LESSON_KINDS.map((k) => (
            <label
              key={k.key}
              className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 font-mono text-xs ${d.kind === k.key ? "border-accent bg-accent/[0.1] text-accent" : "border-border text-muted"}`}
            >
              <input type="radio" name="lesson-kind" value={k.key} checked={d.kind === k.key} onChange={() => set("kind", k.key)} className="sr-only" />
              {k.label}
            </label>
          ))}
        </div>
        <p className="mt-1.5 prose-serif-xs text-muted">{LESSON_KINDS.find((k) => k.key === d.kind)?.hint}</p>
      </fieldset>

      <label className="block">
        <span className={label}>Title</span>
        <input id="lesson-title" value={d.title} maxLength={140} onChange={(e) => set("title", e.target.value)} placeholder="The stages of labour" className={input} />
      </label>

      {(d.kind === "VIDEO" || d.kind === "LINK") && (
        <label className="block">
          <span className={label}>{d.kind === "VIDEO" ? "Video link (YouTube or Vimeo)" : "Link"}</span>
          <input id="lesson-url" value={d.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" className={input} />
        </label>
      )}
      {d.kind === "VIDEO" && (
        <div>
          <span className={label}>Or upload the video</span>
          <Upload id="lesson-video" accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp" what="video" current={mediaKind(d.mediaUrl) === "video" ? d.mediaUrl : ""} onDone={(u) => set("mediaUrl", u)} />
          <p className="mt-1 prose-serif-xs text-muted">Long videos are better as a link: uploads count against storage.</p>
        </div>
      )}
      {d.kind === "FILE" && (
        <div>
          <span className={label}>The handout</span>
          <Upload id="lesson-pdf" accept="application/pdf" what="PDF" current={mediaKind(d.mediaUrl) === "pdf" ? d.mediaUrl : ""} onDone={(u) => set("mediaUrl", u)} />
        </div>
      )}

      <div>
        <span className={label}>A picture (optional)</span>
        <Upload id="lesson-image" accept="image/jpeg,image/png,image/webp,image/gif" what="picture" current={d.imageUrl} onDone={(u) => set("imageUrl", u)} />
        <p className="mt-1 prose-serif-xs text-muted">A chart, a diagram, a photo. Use only pictures you have the right to share.</p>
      </div>

      <label className="block">
        <span className={label}>{d.kind === "ARTICLE" ? "Your words" : "Your words (optional)"}</span>
        <textarea id="lesson-body" value={d.body} rows={d.kind === "ARTICLE" ? 10 : 4} maxLength={12000} onChange={(e) => set("body", e.target.value)} className={input} />
        <span className="mt-1 block prose-serif-xs text-muted">A blank line starts a new paragraph. Start a line with “## ” for a heading, or “- ” for a list.</span>
      </label>

      {d.kind === "CHECKLIST" && (
        <label className="block">
          <span className={label}>Things to tick, one per line</span>
          <textarea id="lesson-checklist" value={d.checklist} rows={6} onChange={(e) => set("checklist", e.target.value)} placeholder={"Car seat fitted\nBirth preferences printed"} className={input} />
        </label>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Who it is for</span>
          <select id="lesson-audience" value={d.audience} onChange={(e) => set("audience", e.target.value)} className={input}>
            {AUDIENCES.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block prose-serif-xs text-muted">Her partner sees a lesson only if she let him join in.</span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-3 py-3 sm:mt-6">
          <input id="lesson-faith" type="checkbox" checked={d.faith} onChange={(e) => set("faith", e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
          <span>
            <span className="block prose-serif-sm text-ink">Includes faith content</span>
            <span className="block prose-serif-xs text-muted">A family who chose Oyun without religious content sees it folded away and labelled, to open if they like.</span>
          </span>
        </label>
      </div>

      {(id && initial?.draft) || d.draft ? (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-dashed border-border px-3 py-3">
          <input id="lesson-draft" type="checkbox" checked={d.draft} onChange={(e) => set("draft", e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
          <span>
            <span className="block prose-serif-sm text-ink">Still writing</span>
            <span className="block prose-serif-xs text-muted">Families won&rsquo;t receive it, by hand or through a course, until you untick this.</span>
          </span>
        </label>
      ) : null}

      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-60">
          {pending ? "Saving…" : id ? "Save changes" : "Save lesson"}
        </button>
        {said && <span className="prose-serif-xs text-accent" role="status">{said}</span>}
      </div>
    </div>
  );
}
