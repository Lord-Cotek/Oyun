"use client";

import { useRef } from "react";
import { useFormStatus } from "react-dom";
import { addPrayerRequest } from "@/app/prayer/actions";
import { DraftTextarea } from "@/components/ui/DraftTextarea";

export function PrayerForm({ general = false }: { general?: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={formRef}
      action={async (fd) => {
        await addPrayerRequest(fd);
        formRef.current?.reset();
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
      <Submit general={general} />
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
