"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { recordBirth } from "@/app/journey/birth-actions";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { OyunMark } from "@/components/ui/OyunMark";
import {
  earliestBirthDate,
  gestationAtBirth,
  toDateInput,
  weeksLabel,
} from "@/lib/birth";

const inputClass =
  "w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 font-mono text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";

/** Today in the browser's own calendar, as yyyy-mm-dd. */
function localToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * Logging the birth — whenever it comes.
 *
 * Three ways in, chosen by lib/birth.ts `birthPrompt`:
 *  - quiet  from 20 weeks: one small line, for a baby who comes early
 *  - card   the last three weeks: the question, asked plainly
 *  - open   past the due date: the form itself
 *
 * The mother and her partner both see it. Whoever logs it, the other is told.
 */
export function BirthMoment({
  babyCount,
  variant,
  dueDate,
  viewer,
  motherName,
  doulaName,
}: {
  babyCount: number;
  variant: "quiet" | "card" | "open";
  /** The due date, yyyy-mm-dd. */
  dueDate: string;
  viewer: "MOTHER" | "PARTNER";
  /** Her first name, for the partner's form. */
  motherName?: string | null;
  /** Her doula's name, when one is linked to this journey. */
  doulaName?: string | null;
}) {
  const [open, setOpen] = useState(variant === "open");
  const [birthDate, setBirthDate] = useState("");
  const plural = babyCount > 1;
  const due = new Date(`${dueDate}T00:00:00.000Z`);
  const min = toDateInput(earliestBirthDate(due));
  const max = localToday();

  if (!open && variant === "quiet") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-3">
        <p className="font-mono text-xs text-muted">
          {plural ? "Little ones" : "Little one"} arrived early?
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="font-mono text-xs font-medium text-accent underline-offset-4 hover:underline"
        >
          Log the birth
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <Card className="border-accent2/40 bg-accent2/[0.06]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <OyunMark size={28} className="text-ink" />
            <p className="font-mono text-sm text-ink">
              Has your {plural ? "little ones" : "little one"} arrived?
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-lg bg-accent px-4 py-2 font-mono text-sm font-medium text-on-accent transition-colors hover:bg-accent-deep"
          >
            Yes — welcome them
          </button>
        </div>
      </Card>
    );
  }

  // "Born at 30 weeks and 2 days" while the date is still being chosen.
  const g =
    birthDate && birthDate >= min && birthDate <= max
      ? gestationAtBirth(due, new Date(`${birthDate}T00:00:00.000Z`))
      : null;

  return (
    <Card className="border-accent/40 bg-accent/[0.06] p-8">
      <Eyebrow className="mb-3">A new life</Eyebrow>
      <h2 className="font-serif text-3xl leading-snug text-ink">
        Welcome, little {plural ? "ones" : "one"}. 🌱
      </h2>
      <p className="mt-3 max-w-prose prose-serif-sm text-muted">
        Tell us when they arrived and their name{plural ? "s" : ""}. Early or
        late, any day from 20 weeks can be logged. We&rsquo;ll set your journey
        to the right day, begin their profile{plural ? "s" : ""}, and remember
        this first of all firsts.
      </p>

      <form action={recordBirth} className="mt-6 space-y-4">
        <div className="grid max-w-md gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="eyebrow mb-2 block text-muted">Birth date</span>
            <input
              type="date"
              name="birthDate"
              required
              min={min}
              max={max}
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="eyebrow mb-2 block text-muted">Time (optional)</span>
            <input type="time" name="birthTime" className={inputClass} />
          </label>
        </div>

        {g && (
          <p className="font-mono text-xs text-ink" aria-live="polite">
            Born at {weeksLabel(g.weeks, g.days)}
            {g.early
              ? ", earlier than expected. Oyun will show their age from the due date too."
              : "."}
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: babyCount }).map((_, i) => (
            <label key={i} className="block">
              <span className="eyebrow mb-2 block text-muted">
                {plural ? `Baby ${i + 1} name` : "Baby's name"}
              </span>
              <input
                name={`name${i}`}
                placeholder="Their name"
                className={inputClass}
              />
            </label>
          ))}
        </div>

        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            name="specialCare"
            className="mt-0.5 h-5 w-5 accent-[color:var(--accent)]"
          />
          <span className="font-mono text-xs text-muted">
            {plural ? "They're" : "Baby is"} being looked after in special care (a
            neonatal unit). Your circle won&rsquo;t see this.
          </span>
        </label>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="share"
            defaultChecked
            className="h-5 w-5 accent-[color:var(--accent)]"
          />
          <span className="font-mono text-xs text-muted">
            Share the joy with {viewer === "MOTHER" ? "my" : "our"} circle
          </span>
        </label>
        {doulaName && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="tellDoula"
              defaultChecked
              className="h-5 w-5 accent-[color:var(--accent)]"
            />
            <span className="font-mono text-xs text-muted">
              Tell {viewer === "MOTHER" ? "my" : "our"} doula, {doulaName}
            </span>
          </label>
        )}
        {viewer === "PARTNER" && (
          <p className="font-mono text-[0.7rem] text-muted">
            {motherName || "The mother"} will be told you logged it, whichever
            you choose here.
          </p>
        )}

        <div className="flex items-center gap-3">
          <Submit />
          {variant !== "open" && (
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="tap font-mono text-xs text-muted hover:text-ink"
            >
              Not yet
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-accent px-5 py-3 font-mono text-sm font-medium text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-50"
    >
      {pending ? "Welcoming…" : "Welcome them"}
    </button>
  );
}
