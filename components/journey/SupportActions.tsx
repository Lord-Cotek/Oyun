"use client";

import { useState, useTransition } from "react";
import { markSupport, type SupportTo } from "@/app/journey/support-actions";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { SUPPORT_WORD_MAX } from "@/lib/support-words";

/**
 * "Stand with her today": I prayed / I reached out, with a short word if they
 * want, and — for the circle — whether it is for her, her husband, or both.
 * Each recipient is told once a day however many times this is tapped; see
 * app/journey/support-actions.ts.
 */
export function SupportActions({
  prayedToday,
  reachedOutToday,
  myWord = null,
  prayedLast7,
  motherName,
  voice,
  giver = "CIRCLE",
  partnerName = null,
  showStats = true,
}: {
  prayedToday: boolean;
  reachedOutToday: boolean;
  /** The word they already sent today, if any. */
  myWord?: string | null;
  /** Still counted by getSupportSummary; the card says "of the last 7" on
   *  purpose, so there is no run to break. */
  streak?: number;
  prayedLast7: number;
  motherName: string;
  /** How Oyun speaks to whoever is reading — see lib/voice.ts. The record
   *  underneath is the same either way; only the words for it change. */
  voice?: string | null;
  /** Who is giving: the circle chooses whom; her husband gives to her; she to him. */
  giver?: "CIRCLE" | "PARTNER" | "MOTHER";
  /** Her husband's name, when there is one — offered to the circle as a choice. */
  partnerName?: string | null;
  showStats?: boolean;
}) {
  const [pending, start] = useTransition();
  const general = voice === "GENERAL";
  const [done, setDone] = useState({ prayed: prayedToday, reachedOut: reachedOutToday });
  const [to, setTo] = useState<SupportTo>("her");
  const [wordOpen, setWordOpen] = useState(false);
  const [word, setWord] = useState(myWord ?? "");
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const canChoose = giver === "CIRCLE" && !!partnerName;
  const pron = giver === "MOTHER" || to === "him" ? "him" : to === "both" ? "them" : "her";
  const herFirst = motherName.split(/\s+/)[0];
  const hisFirst = (partnerName ?? "him").split(/\s+/)[0];

  function tap(kind: "prayed" | "reachedOut") {
    const was = done[kind];
    setDone((d) => ({ ...d, [kind]: !was }));
    setSaid(null);
    start(async () => {
      const r = await markSupport(kind, was ? { undo: true } : { to, text: word }).catch(() => ({
        ok: false as const,
        error: "That didn't reach them. Tap again?",
      }));
      if (!r.ok) {
        setDone((d) => ({ ...d, [kind]: was }));
        setFailed(true);
        setSaid(r.error);
      } else if (!was && word.trim()) {
        setFailed(false);
        setSaid("Sent, with your word.");
      }
    });
  }

  // A word written after the tap goes onto what is already marked today,
  // without telling anybody a second time.
  function saveWord() {
    const kinds = (["prayed", "reachedOut"] as const).filter((k) => done[k]);
    if (kinds.length === 0) return;
    start(async () => {
      for (const k of kinds) {
        const r = await markSupport(k, { to, text: word }).catch(() => ({ ok: false as const, error: "That didn't save." }));
        if (!r.ok) {
          setFailed(true);
          setSaid(r.error);
          return;
        }
      }
      setFailed(false);
      setSaid("Your word is with them.");
    });
  }

  const pill = (value: SupportTo, label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={to === value}
      onClick={() => setTo(value)}
      className={`tap rounded-full border px-3 py-1 font-mono text-xs transition-colors ${
        to === value ? "border-accent/60 bg-accent/10 text-accent" : "border-border text-muted hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  const anyDone = done.prayed || done.reachedOut;

  return (
    <div>
      <Eyebrow className="mb-3">
        Stand with {giver === "MOTHER" ? hisFirst : canChoose && to !== "her" ? (to === "him" ? hisFirst : "them") : "her"} today
      </Eyebrow>

      {canChoose && (
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Who this is for">
          <span className="font-mono text-xs text-muted">For</span>
          {pill("her", herFirst)}
          {pill("him", hisFirst)}
          {pill("both", "Both")}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <ActionButton
          done={done.prayed}
          disabled={pending}
          label={general ? `I held ${pron} in mind` : `I prayed for ${pron}`}
          doneLabel={general ? "Held in mind" : "Prayed today"}
          onClick={() => tap("prayed")}
        />
        <ActionButton
          done={done.reachedOut}
          disabled={pending}
          label="I reached out"
          doneLabel="Reached out"
          onClick={() => tap("reachedOut")}
        />
      </div>

      {wordOpen ? (
        <div className="mt-3">
          <label htmlFor="support-word" className="block font-mono text-xs text-muted">
            {anyDone ? "A short word" : "A short word, sent when you tap"}
          </label>
          <textarea
            id="support-word"
            value={word}
            onChange={(e) => setWord(e.target.value.slice(0, SUPPORT_WORD_MAX))}
            maxLength={SUPPORT_WORD_MAX}
            rows={2}
            className="mt-1.5 w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 font-serif text-base text-ink focus:border-accent focus:outline-none"
            placeholder={general ? "Thinking of you this morning." : "Praying for peace at the scan today."}
          />
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="font-mono text-[0.6875rem] text-muted">
              {word.length}/{SUPPORT_WORD_MAX}
            </span>
            {anyDone && word.trim() && word.trim() !== (myWord ?? "") && (
              <button
                type="button"
                disabled={pending}
                onClick={saveWord}
                className="tap font-mono text-xs text-accent underline-offset-2 hover:underline disabled:opacity-50"
              >
                Send this word
              </button>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setWordOpen(true)}
          className="tap mt-3 font-mono text-xs text-accent underline-offset-2 hover:underline"
        >
          {myWord ? "Change your word" : "Add a short word"}
        </button>
      )}

      {said && (
        <p role="status" className={`mt-2 font-mono text-xs ${failed ? "text-negative" : "text-accent"}`}>
          {said}
        </p>
      )}

      {showStats && (
        <div className="mt-4 flex items-center gap-4">
          <div className="shrink-0">
            <p className="font-serif text-3xl leading-none text-accent">{prayedLast7}</p>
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
      )}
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
      className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-mono text-xs transition-colors disabled:opacity-50 ${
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
