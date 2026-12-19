"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { sendEncouragement } from "@/app/journey/support-actions";

export function EncouragementBox({
  toName,
  verseRef,
  placeholder,
}: {
  toName: string;
  verseRef?: string;
  placeholder?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  // Said in place, briefly: a word that vanished from the box with nothing
  // else changing read as lost. A failure keeps the words and says so here,
  // rather than throwing them to the error page.
  const [said, setSaid] = useState<"sent" | "failed" | null>(null);
  useEffect(() => {
    if (said !== "sent") return;
    const t = setTimeout(() => setSaid(null), 4000);
    return () => clearTimeout(t);
  }, [said]);
  return (
    <form
      ref={formRef}
      action={async (fd) => {
        setSaid(null);
        try {
          await sendEncouragement(fd);
          formRef.current?.reset();
          setSaid("sent");
        } catch {
          setSaid("failed");
        }
      }}
      className="space-y-3"
    >
      {verseRef && <input type="hidden" name="verseRef" value={verseRef} />}
      <textarea
        name="body"
        rows={3}
        required
        maxLength={1000}
        placeholder={placeholder ?? `A word to carry ${toName} today…`}
        className="w-full resize-none rounded-lg border border-border bg-bg px-3.5 py-2.5 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
      />
      <div className="flex items-center justify-between gap-3">
        {verseRef ? (
          <span className="font-mono text-xs text-muted">
            Sending with {verseRef}
          </span>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Said said={said} sent={`Sent to ${toName}.`} />
          <Submit />
        </div>
      </div>
    </form>
  );
}

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-accent px-4 py-2 font-mono text-sm font-medium text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-50"
    >
      {pending ? "Sending…" : "Send encouragement"}
    </button>
  );
}

/** The one-line answer beside the button: sent, or not, and nothing lost. */
function Said({ said, sent }: { said: "sent" | "failed" | null; sent: string }) {
  return (
    <span role="status" aria-live="polite" className="font-mono text-xs">
      {said === "sent" && <span className="text-accent">{sent}</span>}
      {said === "failed" && (
        <span className="text-negative">That didn&rsquo;t go through. Your words are still here — try again?</span>
      )}
    </span>
  );
}
