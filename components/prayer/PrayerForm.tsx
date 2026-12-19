"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { addPrayerRequest } from "@/app/prayer/actions";
import { DraftTextarea } from "@/components/ui/DraftTextarea";

export function PrayerForm({ general = false }: { general?: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  // Said in place, briefly (see EncouragementBox): shared, or not — and on a
  // failure the words stay in the boxes instead of going to the error page.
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
          await addPrayerRequest(fd);
          formRef.current?.reset();
          setSaid("sent");
        } catch {
          setSaid("failed");
        }
      }}
      className="space-y-3"
    >
      <input
        id="prayer-title"
        aria-label="What to pray for"
        name="title"
        required
        maxLength={200}
        placeholder={general ? "What would you like your circle to hold with you?" : "What can your circle pray for?"}
        className="prose-serif-sm w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 text-ink placeholder:text-muted focus:border-accent focus:outline-none"
      />
      <DraftTextarea
        draftKey="prayer:request"
        name="body"
        aria-label="More detail (optional)"
        rows={3}
        placeholder="Any detail you'd like to add (optional)"
        className="w-full resize-none rounded-lg border border-border bg-bg px-3.5 py-2.5 prose-serif-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Submit general={general} />
        <Said said={said} sent="Shared with your circle." />
      </div>
    </form>
  );
}

function Submit({ general }: { general: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-accent px-4 py-2 font-mono text-sm font-medium text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-50"
    >
      {pending ? "Sharing…" : general ? "Ask for support" : "Ask for prayer"}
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
