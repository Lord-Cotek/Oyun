import { Linked } from "@/components/ui/Linked";
import { blocksOf, embedFor, kindLabel, mediaKind } from "@/lib/doula-lessons";

export type LessonShape = {
  title: string;
  kind: string;
  body: string | null;
  url: string | null;
  mediaUrl: string | null;
  imageUrl: string | null;
  checklist: string[];
};

/**
 * One lesson, as she made it — lib/doula-lessons.ts. Her words in blocks
 * (headings, paragraphs, lists), any link in them clickable; a picture; a
 * video embedded (YouTube, Vimeo or her own upload) or a link out; a PDF to
 * open. A checklist's ticking is drawn by the caller (`checklist` slot), so
 * this stays the same on the doula's preview and the family's page.
 */
export function LessonView({ l, checklist, by }: { l: LessonShape; checklist?: React.ReactNode; by?: string }) {
  const embed = embedFor(l.url);
  const media = mediaKind(l.mediaUrl);
  return (
    <article className="space-y-4">
      <div>
        <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
          {kindLabel(l.kind)}
          {by ? ` · from ${by}` : ""}
        </p>
        <h2 className="mt-1 font-serif text-2xl leading-snug text-ink">{l.title}</h2>
      </div>

      {l.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={l.imageUrl} alt="" className="w-full max-w-2xl rounded-xl border border-border bg-bg object-contain" />
      )}

      {l.kind === "VIDEO" && embed && (
        <div className="relative w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-black" style={{ aspectRatio: "16 / 9" }}>
          <iframe
            src={embed}
            title={l.title}
            loading="lazy"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            className="absolute inset-0 h-full w-full"
          />
        </div>
      )}
      {l.kind === "VIDEO" && !embed && media === "video" && (
        <video src={l.mediaUrl!} controls playsInline preload="metadata" className="max-h-[70vh] w-full max-w-2xl rounded-xl border border-border bg-black" />
      )}
      {(l.kind === "LINK" || (l.kind === "VIDEO" && !embed && l.url)) && l.url && (
        <a
          href={l.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="flex max-w-2xl items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-accent"
        >
          <span className="min-w-0 break-words font-mono text-xs text-ink">{l.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
          <span aria-hidden className="font-mono text-xs text-accent">
            Open ↗
          </span>
        </a>
      )}
      {l.kind === "FILE" && media === "pdf" && (
        <a
          href={l.mediaUrl!}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-lg border border-accent/60 px-4 font-mono text-xs text-accent hover:bg-accent/[0.06]"
        >
          Open the handout (PDF) ↗
        </a>
      )}

      {blocksOf(l.body).length > 0 && (
        <div className="max-w-prose space-y-3">
          {blocksOf(l.body).map((b, i) =>
            b.kind === "h" ? (
              <h3 key={i} className="pt-1 font-serif text-xl text-ink">
                {b.text}
              </h3>
            ) : b.kind === "ul" ? (
              <ul key={i} className="space-y-1.5">
                {b.items.map((it, j) => (
                  <li key={j} className="flex items-baseline gap-2.5 prose-serif-sm text-ink">
                    <span aria-hidden className="font-mono text-xs text-muted">
                      •
                    </span>
                    <span>
                      <Linked text={it} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p key={i} className="whitespace-pre-line prose-serif-sm text-ink/90">
                <Linked text={b.text} />
              </p>
            ),
          )}
        </div>
      )}

      {l.kind === "CHECKLIST" &&
        (checklist ?? (
          <ul className="max-w-prose space-y-1.5">
            {l.checklist.map((c) => (
              <li key={c} className="flex gap-2.5 prose-serif-sm text-ink">
                <span aria-hidden className="font-mono text-xs text-muted">
                  ☐
                </span>
                {c}
              </li>
            ))}
          </ul>
        ))}
    </article>
  );
}
