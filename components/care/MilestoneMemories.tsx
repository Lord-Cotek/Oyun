"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addMilestoneMemory, deleteMilestoneMemory } from "@/app/firsts/actions";
import { filesFromForm, uploadOneToBlob } from "@/lib/blob-client";
import { PhotoGallery } from "@/components/ui/PhotoGallery";
import { ConfirmButton } from "@/components/ui/Confirm";

export type MemoryData = {
  id: string;
  text: string | null;
  photoUrl: string | null;
  authorId: string;
  authorName: string;
  at: string; // ISO
};

const MAX = 1000;

/**
 * Memories added to one first — by either parent or, once they have opened
 * the children's pages, by the circle. A few words and at most one photo,
 * uploaded from the browser the same way the firsts' own photos are.
 *
 * Removable by whoever added it, or by either parent (`canRemoveAny`); the
 * server checks both again — app/firsts/actions.ts.
 */
export function MilestoneMemories({
  milestoneId,
  memories,
  viewerId,
  canRemoveAny,
}: {
  milestoneId: string;
  memories: MemoryData[];
  viewerId: string;
  canRemoveAny: boolean;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="mt-2">
      {memories.length > 0 && (
        <ul className="mt-1 space-y-2 border-l border-border pl-3">
          {memories.map((m) => (
            <li key={m.id}>
              <p className="flex flex-wrap items-baseline gap-x-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                <span className="text-ink">{m.authorId === viewerId ? "You" : m.authorName}</span>
                <span suppressHydrationWarning>
                  {new Date(m.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                </span>
                {(m.authorId === viewerId || canRemoveAny) && (
                  <ConfirmButton
                    describe="this memory"
                    word="Remove"
                    sure="Remove — sure?"
                    press="none"
                    onConfirm={async () => {
                      const r = await deleteMilestoneMemory(m.id);
                      router.refresh();
                      return r;
                    }}
                    className="tap normal-case tracking-normal text-muted underline-offset-2 hover:text-negative hover:underline"
                  />
                )}
              </p>
              {m.text && <p className="mt-0.5 whitespace-pre-wrap prose-serif-xs text-ink">{m.text}</p>}
              {m.photoUrl && <PhotoGallery urls={[m.photoUrl]} alt={m.text ?? "A memory of this first"} />}
            </li>
          ))}
        </ul>
      )}

      {open ? (
        <form
          ref={formRef}
          className="mt-2 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const form = formRef.current;
            if (!form) return;
            const fd = new FormData(form);
            setError(null);
            start(async () => {
              try {
                // The photograph goes straight to storage from the browser;
                // only its address travels to the server (lib/photos.ts).
                const files = filesFromForm(form, "photo");
                fd.delete("photo");
                if (files.length) {
                  setBusy("Uploading the photo…");
                  const url = await uploadOneToBlob(files, "milestones");
                  if (url) fd.set("photoUrl", url);
                }
                setBusy(null);
                const r = await addMilestoneMemory(fd);
                if (!r.ok) setError(r.error);
                else {
                  form.reset();
                  setOpen(false);
                  router.refresh();
                }
              } catch (err) {
                setBusy(null);
                setError(err instanceof Error ? err.message : "That didn’t save.");
              }
            });
          }}
        >
          <input type="hidden" name="milestoneId" value={milestoneId} />
          <textarea
            name="text"
            maxLength={MAX}
            rows={2}
            aria-label="Your memory of this first"
            placeholder="What you remember of it, or what you want them to know…"
            className="w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 prose-serif-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
          <label className="block font-mono text-xs text-muted">
            <span className="mb-1 block">A photo (optional)</span>
            <input type="file" name="photo" accept="image/*" className="block w-full text-xs text-muted" />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-mono text-xs font-medium text-on-accent hover:bg-accent-deep disabled:opacity-50"
            >
              {pending ? busy ?? "Adding…" : "Add the memory"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="tap font-mono text-xs text-muted hover:text-ink"
            >
              Cancel
            </button>
            {error && (
              <span role="alert" className="font-mono text-xs text-negative">
                {error}
              </span>
            )}
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="tap mt-1 font-mono text-xs text-accent underline underline-offset-4"
        >
          Add a memory
        </button>
      )}
    </div>
  );
}
