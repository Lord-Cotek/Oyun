"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { writeToDoctor } from "./actions";

const field =
  "w-full rounded-lg border border-border bg-bg px-3 py-2.5 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";
const MAX = 2000;

/**
 * She starts a note to one of the doctors she shares with. A choice of doctor
 * only when there is more than one; the thread then sits with the others,
 * and either of them can add to it.
 */
export function WriteToDoctor({ doctors }: { doctors: { linkId: string; name: string }[] }) {
  const router = useRouter();
  const [linkId, setLinkId] = useState(doctors[0]?.linkId ?? "");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  if (doctors.length === 0) return null;
  const to = doctors.find((d) => d.linkId === linkId)?.name.split(",")[0] ?? "your doctor";

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setSent(false);
        start(async () => {
          const r = await writeToDoctor({ linkId, body });
          if (!r.ok) setError(r.error ?? "That didn’t send.");
          else {
            setBody("");
            setSent(true);
            router.refresh();
          }
        });
      }}
    >
      {doctors.length > 1 && (
        <label className="block">
          <span className="eyebrow mb-1.5 block text-muted">To</span>
          <select
            value={linkId}
            onChange={(e) => setLinkId(e.target.value)}
            className="w-full rounded-lg border border-border bg-bg px-3 py-2.5 font-mono text-sm text-ink focus:border-accent focus:outline-none"
          >
            {doctors.map((d) => (
              <option key={d.linkId} value={d.linkId}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <textarea
        aria-label={`Note to ${to}`}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={MAX}
        rows={3}
        placeholder={`A question or a note for ${to}…`}
        className={`${field} resize-y`}
      />
      <p className="prose-serif-xs text-muted">
        {to} is told a note has arrived, never what it says, and reads it in Oyun. Not for anything urgent: for that,
        call your maternity unit or emergency services.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || !body.trim() || !linkId}
          className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-mono text-xs font-medium text-on-accent hover:bg-accent-deep disabled:opacity-50"
        >
          {pending ? "Sending…" : "Send note"}
        </button>
        {sent && (
          <span className="font-mono text-xs text-positive" role="status">
            Sent.
          </span>
        )}
        {error && (
          <span className="font-mono text-xs text-negative" role="alert">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}
