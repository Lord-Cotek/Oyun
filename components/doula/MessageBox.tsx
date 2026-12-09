"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendDoulaMessage } from "@/app/doula/talk-actions";
import { sendFamilyMessage } from "@/app/my-doula/actions";

/** Write a message. The other side is told there is one, never what it says. */
export function MessageBox({ linkId, side }: { linkId: string; side: "doula" | "family" }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="sr-only">Your message</span>
        <textarea
          id="message-body"
          value={text}
          rows={3}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a message"
          className="prose-serif-sm w-full rounded-lg border border-border bg-bg px-4 py-3 text-ink focus:border-accent focus:outline-none"
        />
      </label>
      {error && <p className="font-mono text-xs text-negative">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="prose-serif-xs text-muted">Not for emergencies. In an emergency, call your local emergency number.</p>
        <button
          type="button"
          disabled={pending || !text.trim()}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = side === "doula" ? await sendDoulaMessage(linkId, text) : await sendFamilyMessage(linkId, text);
              if (!r.ok) return setError(r.error ?? "That didn’t send.");
              setText("");
              router.refresh();
            })
          }
          className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-50"
        >
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
    </div>
  );
}
