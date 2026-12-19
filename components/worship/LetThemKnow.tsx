"use client";

import { useEffect, useMemo, useState, useTransition } from "react";

export type TellMember = { userId: string; name: string };
type TellResult = { ok: true; name: string; already: boolean } | { ok: false; error: string };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

/**
 * Who on Oyun this name most likely is: the whole name, or a member whose
 * first name is in it ("Pooja" for "Pooja Cotek", "Aunty Bisi" for "Bisi").
 * A guess only, shown so the family can confirm it with one tap.
 */
export function likelyMember(name: string, members: TellMember[]): TellMember | null {
  const n = norm(name);
  if (!n) return null;
  const exact = members.find((m) => norm(m.name) === n);
  if (exact) return exact;
  const words = new Set(n.split(" "));
  return (
    members.find((m) => {
      const first = norm(m.name).split(" ")[0];
      return first.length >= 3 && (words.has(first) || norm(m.name).includes(n));
    }) ?? null
  );
}

/** The words a family sends to someone outside the app, ready to change. */
export function draftMessage(name: string, sender: { first: string; house: string }): string {
  const plain = name.trim();
  const greeting = /^the\s/i.test(plain) || /\b(family|fam|and|&)\b/i.test(plain) ? "Hi all" : `Hi ${plain.split(/\s+/)[0]}`;
  return `${greeting},\n\nJust to let you know, our family is praying for you. God bless you.\n\n${sender.first}, ${sender.house}`;
}

/**
 * "Let them know": the family tells the person they are praying for.
 * Someone in this circle on Oyun gets a notice in the app. Anyone else gets
 * the family's own message, sent from their own phone: WhatsApp, a text or
 * an email, so nothing goes out without their tap.
 */
export function LetThemKnow({
  id,
  name,
  members,
  sender,
  onTell,
}: {
  id: string;
  name: string;
  members: TellMember[];
  sender: { first: string; house: string };
  onTell: (id: string, userId: string) => Promise<TellResult>;
}) {
  const guess = useMemo(() => likelyMember(name, members), [name, members]);
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<string>(guess?.userId ?? "");
  const [text, setText] = useState(() => draftMessage(name, sender));
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [pending, start] = useTransition();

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
        Let them know
      </button>
    );
  }

  const tell = () =>
    start(async () => {
      setSaid(null);
      const r = await onTell(id, who).catch(() => ({ ok: false as const, error: "That did not send. Please try again." }));
      if (r.ok) {
        setFailed(false);
        setSaid(r.already ? `${r.name} was already told today.` : `${r.name} has been told on Oyun that you're praying for them.`);
      } else {
        setFailed(true);
        setSaid(r.error);
      }
    });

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
    <div className="mt-3 w-full rounded-xl border border-border bg-bg p-4" data-testid="let-them-know">
      <p className="eyebrow text-muted">Let {name} know</p>

      {members.length > 0 && (
        <div className="mt-3">
          <label className="block font-mono text-xs text-muted" htmlFor={`tell-who-${id}`}>
            {guess ? "In your circle on Oyun" : "Are they in your circle on Oyun?"}
          </label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <select
              id={`tell-who-${id}`}
              value={who}
              onChange={(e) => setWho(e.target.value)}
              className="min-h-10 rounded-lg border border-border bg-surface px-3 font-mono text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="">Not on Oyun</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
            {who && (
              <button
                type="button"
                disabled={pending}
                onClick={tell}
                className="inline-flex min-h-10 items-center rounded-lg bg-accent px-3.5 py-2 font-mono text-xs font-medium text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-50"
              >
                {pending ? "Sending…" : "Send a notice on Oyun"}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="mt-4">
        <label className="block font-mono text-xs text-muted" htmlFor={`tell-text-${id}`}>
          {members.length > 0 ? "Or send them a message yourself" : "Send them a message yourself"}
        </label>
        <textarea
          id={`tell-text-${id}`}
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
            href={`mailto:?subject=${encodeURIComponent("We're praying for you")}&body=${encodeURIComponent(text)}`}
            className={btn}
          >
            Email
          </a>
          {canShare && (
            <button
              type="button"
              onClick={() => navigator.share({ text }).catch(() => {})}
              className={btn}
            >
              Share another way
            </button>
          )}
          <button type="button" onClick={copy} className={btn}>
            Copy
          </button>
        </div>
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
