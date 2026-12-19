"use client";

import { useState, useTransition } from "react";
import { thankSupport } from "@/app/journey/support-actions";
import { Eyebrow } from "@/components/ui/Eyebrow";
import type { ReceivedGiver } from "@/lib/support-notes";

/**
 * "Prayed for you today": who stood with this person today, by name, with any
 * word they added, and a one-tap thank-you that tells them it landed. A
 * small count of the week underneath, so a quiet day does not read as a
 * quiet circle.
 */
export function SupportReceived({
  today,
  week,
  voice,
}: {
  today: ReceivedGiver[];
  week: number;
  voice?: string | null;
}) {
  const general = voice === "GENERAL";
  if (today.length === 0 && week === 0) return null;

  return (
    <div id="support-today" className="notif-target">
      <Eyebrow className="mb-3">{general ? "With you today" : "Prayed for you today"}</Eyebrow>
      {today.length === 0 ? (
        <p className="prose-serif-xs text-muted">
          Nobody has marked today yet. Your circle is still with you.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {today.map((g) => (
            <Row key={g.fromId} giver={g} general={general} />
          ))}
        </ul>
      )}
      <p className="mt-3 font-mono text-xs uppercase tracking-widest text-muted">
        {week} this week
      </p>
    </div>
  );
}

function Row({ giver, general }: { giver: ReceivedGiver; general: boolean }) {
  const [thanked, setThanked] = useState(giver.thanked);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  // What they did, said truthfully for this reader — see lib/voice.ts.
  const prayedWord = general || giver.held ? "held you in mind" : "prayed for you";
  const what =
    giver.prayed && giver.reachedOut
      ? `${prayedWord} and reached out`
      : giver.prayed
        ? prayedWord
        : "reached out";

  return (
    <li className="py-2.5 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="prose-serif-xs text-ink">
            <span className="font-medium">{giver.name}</span> {what}.
          </p>
          {giver.words.map((w) => (
            <p key={w} className="mt-1 whitespace-pre-wrap font-serif text-sm italic text-muted">
              &ldquo;{w}&rdquo;
            </p>
          ))}
        </div>
        {thanked ? (
          <span className="shrink-0 font-mono text-xs text-muted">Thanked</span>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setThanked(true);
              setFailed(false);
              start(async () => {
                const r = await thankSupport(giver.fromId).catch(() => ({ ok: false }));
                if (!r.ok) {
                  setThanked(false);
                  setFailed(true);
                }
              });
            }}
            className="tap shrink-0 font-mono text-xs text-accent underline-offset-2 hover:underline disabled:opacity-50"
          >
            Thank you
          </button>
        )}
      </div>
      {failed && <p role="status" className="mt-1 font-mono text-xs text-negative">That didn&rsquo;t send. Tap again?</p>}
    </li>
  );
}
