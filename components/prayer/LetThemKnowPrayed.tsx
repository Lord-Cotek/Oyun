"use client";

import { useEffect, useState } from "react";

/**
 * "Let them know you're praying": a short message the reader sends from
 * their own phone — WhatsApp, a text, an email, or copied. Nothing leaves
 * the server; whoever asked has already been told in the app when the
 * prayer was held (app/prayer/actions.ts). This is for the personal word on
 * the channel they actually read. The same buttons as Ìdílé's LetThemKnow.
 */
export function LetThemKnowPrayed({
  askerFirst,
  title,
  senderFirst,
  general = false,
}: {
  askerFirst: string;
  title: string;
  senderFirst: string;
  general?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(
    () =>
      `Hi ${askerFirst},\n\n${general ? "Just to say I'm thinking of you" : "Just to let you know I'm praying for you"} — ${title}.\n\n${senderFirst}`,
  );
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && !!navigator.share);
  }, []);

  const btn =
    "inline-flex min-h-10 items-center rounded-lg border border-border px-3.5 py-2 font-mono text-xs text-ink transition-colors hover:border-accent hover:text-accent";

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap font-mono text-xs text-accent underline-offset-2 hover:underline"
      >
        {general ? "Let them know you're thinking of them" : "Let them know you're praying"}
      </button>
    );
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("Message copied.");
      setFailed(false);
    } catch {
      setSaid("Couldn't copy. Press and hold the message to copy it.");
      setFailed(true);
    }
  }

  return (
    <div className="mt-3 w-full rounded-xl border border-border bg-bg p-4" data-testid="let-them-know-prayed">
      <label className="block font-mono text-xs text-muted" htmlFor="tell-prayed-text">
        Send {askerFirst} a message yourself
      </label>
      <textarea
        id="tell-prayed-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        maxLength={600}
        className="mt-1.5 w-full resize-y rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center rounded-lg bg-accent px-3.5 py-2 font-mono text-xs font-medium text-on-accent transition-colors hover:bg-accent-deep"
        >
          WhatsApp
        </a>
        <a href={`sms:?&body=${encodeURIComponent(text)}`} className={btn}>
          Text message
        </a>
        <a
          href={`mailto:?subject=${encodeURIComponent(general ? "Thinking of you" : "Praying for you")}&body=${encodeURIComponent(text)}`}
          className={btn}
        >
          Email
        </a>
        {canShare && (
          <button type="button" onClick={() => navigator.share({ text }).catch(() => {})} className={btn}>
            Share another way
          </button>
        )}
        <button type="button" onClick={copy} className={btn}>
          Copy
        </button>
      </div>
      {said && (
        <p role="status" className={`mt-3 font-mono text-xs ${failed ? "text-negative" : "text-accent"}`}>
          {said}
        </p>
      )}
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setSaid(null);
        }}
        className="tap mt-3 font-mono text-xs text-muted underline-offset-2 hover:underline"
      >
        Close
      </button>
    </div>
  );
}
