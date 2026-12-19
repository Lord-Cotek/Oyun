"use client";

import { useState, useTransition } from "react";
import { Pressable } from "@/components/ui/Pressable";
import { saveThankNote, setReceived, setThanked } from "@/app/registry/actions";
import { THANK_NOTE_MAX } from "@/lib/registry";

export interface ThankYou {
  id: string;
  name: string | null;
  note: string | null;
  item: string;
  when: string;
  thanked: boolean;
  /** She marked it arrived (a thing) or done (a rota day). */
  received: boolean;
  /** The thank-you she wrote, shown to this guest on their own link. */
  thankNote: string | null;
  /** The guest left an address, so the note can also be emailed. */
  canEmail: boolean;
}

/**
 * Who gave what — the list thank-you notes are written from.
 *
 * This is the honest half of "tracking". Nobody here knows what was bought:
 * no shop tells you that, and a registry that claimed to would be lying to a
 * mother about whether her baby has a cot. What is known is who SAID they
 * were getting something, and that is exactly the list she needs at the other
 * end, when the shower is over and there are fourteen notes to write and she
 * cannot remember who brought the muslins.
 *
 * The tick is hers. Nobody is told they have been thanked or not thanked.
 */
export function ThankYous({ rows }: { rows: ThankYou[] }) {
  const [pending, start] = useTransition();
  if (rows.length === 0) return null;

  const left = rows.filter((r) => !r.thanked).length;

  return (
    <div>
      <p className="mb-3 prose-serif-sm text-muted">
        {left === 0
          ? "Everybody has been thanked."
          : `${left} still to thank, of ${rows.length}.`}
      </p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-start gap-3 rounded-xl border border-border bg-bg p-3"
          >
            <input
              id={`thanked-${r.id}`}
              type="checkbox"
              checked={r.thanked}
              disabled={pending}
              onChange={(e) =>
                start(() => setThanked(r.id, e.target.checked).then(() => {}))
              }
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <label htmlFor={`thanked-${r.id}`} className="min-w-0 flex-1">
              <span
                className={`block prose-serif-sm ${
                  r.thanked ? "text-muted line-through" : "text-ink"
                }`}
              >
                {r.name?.trim() || "Someone"} — {r.item}
              </span>
              {r.note && (
                <span className="mt-0.5 block prose-serif-xs text-muted">
                  &ldquo;{r.note}&rdquo;
                </span>
              )}
              <span className="mt-0.5 block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                {r.when}
              </span>
            </label>
            <ThankNote row={r} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Arrived, and a word back. The note shows to this guest on their own link
 * once saved; it is emailed only when she presses Send, and only if they left
 * an address for it.
 */
function ThankNote({ row }: { row: ThankYou }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(row.thankNote ?? "");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const go = (send: boolean) =>
    start(async () => {
      setSaid(null);
      const res = await saveThankNote(row.id, text, send);
      if (!res.ok) setSaid({ ok: false, text: res.error });
      else setSaid({ ok: true, text: send ? "Sent, and on their link." : text.trim() ? "Saved — it shows on their link." : "Taken off their link." });
    });

  return (
    <div className="w-full pl-7">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <label className="inline-flex min-h-11 items-center gap-2 font-mono text-xs text-muted">
          <input
            type="checkbox"
            defaultChecked={row.received}
            disabled={pending}
            onChange={(e) => {
              const on = e.target.checked;
              start(() => setReceived(row.id, on).then(() => {}));
            }}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          Received
        </label>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="tap font-mono text-xs text-accent underline underline-offset-4"
        >
          {row.thankNote ? "Your thank-you" : "Write a thank-you"}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={THANK_NOTE_MAX}
            rows={3}
            aria-label={`Thank-you to ${row.name?.trim() || "them"}`}
            placeholder={`Thank you so much for the ${row.item.toLowerCase()}…`}
            className="w-full resize-y rounded-lg border border-border bg-bg px-3 py-2.5 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
          <p className="prose-serif-xs text-muted">
            Saved, it shows to {row.name?.trim() || "them"} on their own registry link and to nobody else.
            {row.canEmail ? " Send also emails it to the address they left." : " They left no email address."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Pressable
              type="button"
              disabled={pending}
              onClick={() => go(false)}
              className="rounded-lg border border-border px-3 py-2 font-mono text-xs text-ink transition-colors hover:border-accent disabled:opacity-50"
            >
              {pending ? "Saving…" : "Save"}
            </Pressable>
            {row.canEmail && (
              <Pressable
                type="button"
                disabled={pending || !text.trim()}
                onClick={() => go(true)}
                className="rounded-lg bg-accent px-3 py-2 font-mono text-xs font-medium text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-50"
              >
                {pending ? "Sending…" : "Send"}
              </Pressable>
            )}
            {said && (
              <span role="status" className={`font-mono text-xs ${said.ok ? "text-muted" : "text-negative"}`}>
                {said.text}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A second control, for when she has thanked everybody at once. */
export function ThankAll({ ids }: { ids: string[] }) {
  const [pending, start] = useTransition();
  if (ids.length === 0) return null;
  return (
    <Pressable
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          for (const id of ids) await setThanked(id, true);
        })
      }
      className="mt-3 rounded-lg border border-border px-3 py-2 font-mono text-xs text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
    >
      {pending ? "Ticking…" : "Tick them all off"}
    </Pressable>
  );
}
