"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/ui/Confirm";
import { removeClinicianNote, writeClinicianNote } from "@/app/doctor/notes-actions";
import { removeMyNote, replyToDoctor } from "@/app/health/doctor/actions";
import type { NoteThread } from "@/lib/clinician-notes";

const field =
  "w-full rounded-lg border border-border bg-bg px-3 py-2.5 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";
const btn = "inline-flex min-h-11 items-center rounded-lg px-4 font-mono text-xs font-medium disabled:opacity-50";
const MAX = 2000;

/**
 * One thread of notes between a doctor and her — see lib/clinician-notes.ts.
 *
 * `side` is who is looking: the doctor (who may reply while sharing is on),
 * or her household (she replies; her partner only reads — `canReply`).
 */
export function NoteThreadView({
  t,
  side,
  canReply,
  showTest = false,
  showDoctor = false,
}: {
  t: NoteThread;
  side: "doctor" | "family";
  canReply: boolean;
  showTest?: boolean;
  showDoctor?: boolean;
}) {
  const router = useRouter();
  const open = canReply && t.live;
  return (
    <div className="rounded-lg border border-border bg-bg/60 p-4" data-testid="note-thread">
      {(showDoctor || showTest) && (
        <p className="mb-2 font-mono text-[0.7rem] text-muted">
          {showDoctor && <span className="text-ink">{t.doctorName}</span>}
          {showDoctor && showTest && " · "}
          {showTest && (t.checkTitle ? `about ${t.checkTitle}` : "a general note")}
        </p>
      )}
      <ol className="space-y-3">
        {t.messages.map((m) => (
          <li key={m.id} className={m.byClinician ? "" : "border-l-2 border-accent/50 pl-3"} data-testid="note-message">
            <p className="flex flex-wrap items-baseline gap-x-2 font-mono text-[0.7rem] text-muted">
              <span className="text-ink">{m.authorName}</span>
              {m.mine && <span>(you)</span>}
              <span>{m.when}</span>
              {m.mine && !m.removed && (side === "family" || t.live) && (
                <ConfirmButton
                  describe={side === "doctor" ? "your note" : "your reply"}
                  word="Remove"
                  sure="Remove — sure?"
                  press="none"
                  onConfirm={async () => {
                    const r = side === "doctor" && t.linkId ? await removeClinicianNote(t.linkId, m.id) : await removeMyNote(m.id);
                    router.refresh();
                    return r;
                  }}
                  className="ml-auto font-mono text-[0.7rem] text-muted underline-offset-2 hover:text-negative hover:underline"
                />
              )}
            </p>
            {m.removed ? (
              <p className="mt-0.5 prose-serif-xs italic text-muted">Removed by {m.mine ? "you" : "its author"}.</p>
            ) : (
              <p className="mt-0.5 whitespace-pre-wrap break-words prose-serif-sm text-ink">{m.body}</p>
            )}
          </li>
        ))}
      </ol>
      {open ? (
        <ReplyBox
          label={side === "doctor" ? "Add to this note" : "Reply"}
          placeholder={side === "doctor" ? "A follow-up for her…" : `Reply to ${t.doctorName.split(",")[0]}…`}
          send={(body) => (side === "doctor" && t.linkId ? writeClinicianNote({ linkId: t.linkId, rootId: t.id, body }) : replyToDoctor({ rootId: t.id, body }))}
        />
      ) : side === "family" && !t.live ? (
        <p className="mt-3 prose-serif-xs text-muted">
          You no longer share with {t.doctorName.split(",")[0]}. The note stays yours to keep; they can no longer see it or reply.
        </p>
      ) : null}
    </div>
  );
}

function ReplyBox({ label, placeholder, send }: { label: string; placeholder: string; send: (body: string) => Promise<{ ok: boolean; error?: string }> }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await send(body);
          if (!r.ok) setError(r.error ?? "That didn’t send.");
          else {
            setBody("");
            router.refresh();
          }
        });
      }}
    >
      <textarea
        aria-label={label}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={MAX}
        rows={2}
        placeholder={placeholder}
        className={`${field} resize-y`}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || !body.trim()} className={`${btn} border border-border text-ink hover:border-accent`}>
          {pending ? "Sending…" : label}
        </button>
        {error && <span className="font-mono text-xs text-negative" role="alert">{error}</span>}
      </div>
    </form>
  );
}

/**
 * A doctor starts a note — on one test (`checkId`) or in general. Folded
 * away under a button on a test card so a long list stays readable.
 */
export function NewNoteForm({ linkId, checkId, folded = false }: { linkId: string; checkId?: string; folded?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(!folded);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setSent(false);
        }}
        className="font-mono text-xs text-accent underline underline-offset-2"
        data-testid="add-note"
      >
        {sent ? "Note sent · write another" : checkId ? "Write her a note about this test" : "Write her a note"}
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await writeClinicianNote({ linkId, checkId: checkId ?? null, body });
          if (!r.ok) setError(r.error ?? "That didn’t send.");
          else {
            setBody("");
            setSent(true);
            if (folded) setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <textarea
        aria-label={checkId ? "Note about this test" : "Note to her"}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={MAX}
        rows={3}
        placeholder={checkId ? "What this result means for her, and what happens next…" : "A note for her…"}
        className={`${field} resize-y`}
        data-testid="note-body"
      />
      <p className="prose-serif-xs text-muted">
        She sees it, and so does her partner if she shares her health log with them. Oyun tells her a note has
        arrived — never what it says. Not for anything urgent: for that, contact her directly.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || !body.trim()} className={`${btn} bg-accent text-on-accent hover:bg-accent-deep`}>
          {pending ? "Sending…" : "Send note"}
        </button>
        {folded && (
          <button type="button" onClick={() => setOpen(false)} className="font-mono text-xs text-muted underline-offset-2 hover:underline">
            Cancel
          </button>
        )}
        {sent && !folded && <span className="font-mono text-xs text-positive" role="status">Sent.</span>}
        {error && <span className="font-mono text-xs text-negative" role="alert">{error}</span>}
      </div>
    </form>
  );
}
