"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { tellLabourNews, type LabourNews } from "@/app/health/birth/timer/actions";

/** "Sam", "Sam and Grace", "Sam, Grace and Ada". */
function names(list: string[]): string {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/**
 * "Tell them" on the contraction timer: the two things worth saying in one
 * tap each, to the other of the two and to a doula she shares her labour
 * with. Never the circle — that is the box beside this one, and hers to tick.
 * Each is said once in half a day, however often it is pressed.
 */
export function TellThem({ reader }: { reader: "MOTHER" | "PARTNER" }) {
  const [said, setSaid] = useState<Partial<Record<LabourNews, { text: string; failed: boolean }>>>({});
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<LabourNews | null>(null);

  const choices: { kind: LabourNews; label: string }[] = [
    { kind: "waters", label: reader === "MOTHER" ? "My waters have broken" : "Her waters have broken" },
    { kind: "heading_in", label: "We’re heading in" },
  ];

  const send = (kind: LabourNews) => {
    setBusy(kind);
    start(async () => {
      const r = await tellLabourNews(kind).catch(() => ({ ok: false as const, error: "That didn’t send. Try again?" }));
      setBusy(null);
      if (!r.ok) {
        setSaid((s) => ({ ...s, [kind]: { text: r.error, failed: true } }));
        return;
      }
      const text =
        r.sent.length > 0
          ? `sent to ${names(r.sent)}.${r.already.length > 0 ? ` ${names(r.already)} already knew.` : ""}`
          : r.already.length > 0
            ? `already sent to ${names(r.already)} today.`
            : "there’s nobody else to tell yet.";
      setSaid((s) => ({ ...s, [kind]: { text, failed: false } }));
    });
  };

  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="prose-serif-xs text-ink">Tell them</p>
      <p className="mt-1 font-mono text-xs text-muted">
        {reader === "MOTHER" ? "Your partner" : "She"} and any doula {reader === "MOTHER" ? "you share" : "she shares"} labour with hear it straight away.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {choices.map((c) => {
          const done = said[c.kind] && !said[c.kind]!.failed;
          return (
            <Button
              key={c.kind}
              type="button"
              variant="ghost"
              disabled={pending || !!done}
              onClick={() => send(c.kind)}
            >
              {busy === c.kind ? "Sending…" : c.label}
            </Button>
          );
        })}
      </div>
      {choices.map((c) =>
        said[c.kind] ? (
          <p
            key={c.kind}
            role="status"
            className={`mt-2 font-mono text-xs ${said[c.kind]!.failed ? "text-negative" : "text-accent"}`}
          >
            {said[c.kind]!.failed ? said[c.kind]!.text : `${c.label} — ${said[c.kind]!.text}`}
          </p>
        ) : null,
      )}
    </div>
  );
}
