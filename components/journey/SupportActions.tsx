"use client";

import { useTransition } from "react";
import { markSupport } from "@/app/journey/support-actions";
import { Eyebrow } from "@/components/ui/Eyebrow";

export function SupportActions({
  prayedToday,
  reachedOutToday,
  streak,
  prayedLast7,
  motherName,
  voice,
}: {
  prayedToday: boolean;
  reachedOutToday: boolean;
  streak: number;
  prayedLast7: number;
  motherName: string;
  /** How Oyun speaks to whoever is reading — see lib/voice.ts. The record
   *  underneath is the same either way; only the words for it change. */
  voice?: string | null;
}) {
  const [pending, start] = useTransition();
  const general = voice === "GENERAL";

  return (
    <div>
      <Eyebrow className="mb-3">Stand with her today</Eyebrow>
      <div className="grid grid-cols-2 gap-3">
        <ActionButton
          done={prayedToday}
          disabled={pending}
          label={general ? "I held her in mind" : "I prayed for her"}
          doneLabel={general ? "Held in mind" : "Prayed today"}
          onClick={() => start(() => markSupport("prayed"))}
        />
        <ActionButton
          done={reachedOutToday}
          disabled={pending}
          label="I reached out"
          doneLabel="Reached out"
          onClick={() => start(() => markSupport("reachedOut"))}
        />
      </div>

      <div className="mt-4 flex items-center gap-4">
        <div className="shrink-0">
          <p className="font-serif text-3xl leading-none text-accent">
            {prayedLast7}
          </p>
          <p className="mt-1 whitespace-nowrap font-mono text-[0.6875rem] uppercase tracking-wider text-muted">
            of the last 7
          </p>
        </div>
        <div className="h-8 w-px bg-border" aria-hidden />
        <p className="prose-serif-xs text-muted">
          {general
            ? prayedLast7 > 0
              ? `You've held ${motherName} in mind ${prayedLast7} of the last 7 days. Steady presence is the gift; there is no run here to keep up.`
              : `Begin today. Stopping to think of ${motherName} on purpose — what she's carrying, what might help — is not a small thing.`
            : prayedLast7 > 0
              ? `You've prayed for ${motherName} ${prayedLast7} of the last 7 days. Steady presence is the gift; there is no run here to keep up.`
              : `Begin today. A single faithful prayer for ${motherName} is not small in God's eyes.`}
        </p>
      </div>
    </div>
  );
}

function ActionButton({
  done,
  disabled,
  label,
  doneLabel,
  onClick,
}: {
  done: boolean;
  disabled: boolean;
  label: string;
  doneLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={done}
      title={done ? "Tap to undo" : undefined}
      className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-mono text-xs transition-colors disabled:opacity-50 ${
        done
          ? "border-accent/50 bg-accent/10 text-accent"
          : "border-border text-ink hover:border-accent hover:text-accent"
      }`}
    >
      {done ? (
        <>
          <CheckIcon /> {doneLabel}
        </>
      ) : (
        label
      )}
    </button>
  );
}

function CheckIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}
