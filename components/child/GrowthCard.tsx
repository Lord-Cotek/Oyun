"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/ui/Confirm";
import { GrowthChart, type GrowthPoint } from "@/components/child/GrowthChart";
import { addGrowth, removeGrowth } from "@/app/child/care-actions";
import { GROWTH_NOTE_MAX, GROWTH_SAID, ageMonths, showLength, showWeight, type LengthUnit, type WeightUnit } from "@/lib/growth";

export interface GrowthRow {
  id: string;
  /** "2027-03-04" */
  measuredOn: string;
  weightG: number | null;
  lengthMm: number | null;
  headMm: number | null;
  note: string | null;
}

type Measure = "weight" | "length" | "head";

const field =
  "w-full rounded-lg border border-border bg-bg px-3 py-2.5 font-mono text-base text-ink placeholder:text-muted focus:border-accent focus:outline-none sm:text-sm";
const label = "eyebrow mb-1.5 block text-muted";
const pill = (on: boolean) =>
  `inline-flex min-h-9 items-center rounded-full border px-3 font-mono text-xs ${on ? "border-accent bg-accent/[0.1] text-accent" : "border-border text-muted hover:border-accent hover:text-accent"}`;

const fmt = (day: string) =>
  new Date(`${day}T00:00:00.000Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Growth — a child's measurements, as the clinic read them out.
 *
 * A form, the list, and a line over the child's age. Units are the reader's
 * own choice, kept on this phone; the numbers are stored in grams and
 * millimetres whichever they type in.
 */
export function GrowthCard({ childId, name, birthDate, rows }: { childId: string; name: string; birthDate: string | null; rows: GrowthRow[] }) {
  const router = useRouter();
  const [wUnit, setWUnit] = useState<WeightUnit>("kg");
  const [lUnit, setLUnit] = useState<LengthUnit>("cm");
  const [show, setShow] = useState<Measure>("weight");
  const [open, setOpen] = useState(rows.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Remembered on this phone: somebody who thinks in pounds always does.
  useEffect(() => {
    const w = localStorage.getItem("oyun:weight-unit");
    const l = localStorage.getItem("oyun:length-unit");
    if (w === "lb" || w === "kg") setWUnit(w);
    if (l === "in" || l === "cm") setLUnit(l);
  }, []);
  const pickW = (u: WeightUnit) => {
    setWUnit(u);
    localStorage.setItem("oyun:weight-unit", u);
  };
  const pickL = (u: LengthUnit) => {
    setLUnit(u);
    localStorage.setItem("oyun:length-unit", u);
  };

  const birth = birthDate ? new Date(`${birthDate}T00:00:00.000Z`) : null;
  const sorted = useMemo(() => [...rows].sort((a, b) => (a.measuredOn < b.measuredOn ? -1 : 1)), [rows]);
  const has = {
    weight: sorted.some((r) => r.weightG !== null),
    length: sorted.some((r) => r.lengthMm !== null),
    head: sorted.some((r) => r.headMm !== null),
  };
  const shown: Measure = has[show] ? show : has.weight ? "weight" : has.length ? "length" : "head";

  const points: GrowthPoint[] = sorted
    .map((r) => {
      const on = new Date(`${r.measuredOn}T00:00:00.000Z`);
      const raw = shown === "weight" ? r.weightG : shown === "length" ? r.lengthMm : r.headMm;
      if (raw === null) return null;
      const value =
        shown === "weight"
          ? wUnit === "kg"
            ? Math.round(raw / 10) / 100
            : Math.round((raw / 453.59237) * 100) / 100
          : shown === "length" && lUnit === "in"
            ? Math.round((raw / 25.4) * 10) / 10
            : Math.round(raw) / 10;
      return { x: birth ? ageMonths(birth, on) : on.getTime(), label: fmt(r.measuredOn), value };
    })
    .filter((p): p is GrowthPoint => p !== null);
  const unit = shown === "weight" ? wUnit : shown === "length" ? lUnit : "cm";

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const res = await addGrowth(childId, {
        measuredOn: String(fd.get("measuredOn") ?? ""),
        weight: fd.get("weight"),
        weightUnit: wUnit,
        length: fd.get("length"),
        lengthUnit: lUnit,
        head: fd.get("head"),
        note: fd.get("note"),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  const today = new Date().toLocaleDateString("en-CA");

  return (
    <div data-testid="growth-card">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <p className="eyebrow">Growth</p>
        <div className="flex gap-1.5" role="group" aria-label="Weight in">
          {(["kg", "lb"] as const).map((u) => (
            <button key={u} type="button" aria-pressed={wUnit === u} onClick={() => pickW(u)} className={pill(wUnit === u)}>
              {u}
            </button>
          ))}
          {(["cm", "in"] as const).map((u) => (
            <button key={u} type="button" aria-pressed={lUnit === u} onClick={() => pickL(u)} className={pill(lUnit === u)}>
              {u}
            </button>
          ))}
        </div>
      </div>

      {points.length > 1 && (
        <>
          <div className="mb-2 flex gap-1.5" role="group" aria-label="Which measure">
            {(["weight", "length", "head"] as const)
              .filter((m) => has[m])
              .map((m) => (
                <button key={m} type="button" aria-pressed={shown === m} onClick={() => setShow(m)} className={pill(shown === m)}>
                  {m === "weight" ? "Weight" : m === "length" ? "Length" : "Head"}
                </button>
              ))}
          </div>
          <GrowthChart data={points} unit={unit} byAge={!!birth} />
          <p className="mt-1 font-mono text-[0.6875rem] text-muted">{birth ? "By age in months" : "By date"}</p>
        </>
      )}

      {sorted.length === 0 ? (
        <p className="prose-serif-sm text-muted">
          No measurements yet. When the clinic weighs {name.split(" ")[0]}, keep the numbers here.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {[...sorted].reverse().map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-bg/50 px-3 py-2">
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted">
                  {fmt(r.measuredOn)}
                  {birth ? ` · ${ageMonths(birth, new Date(`${r.measuredOn}T00:00:00.000Z`))} months` : ""}
                </p>
                <p className="mt-0.5 font-mono text-sm text-ink">
                  {[
                    r.weightG !== null ? showWeight(r.weightG, wUnit) : null,
                    r.lengthMm !== null ? `${showLength(r.lengthMm, lUnit)} long` : null,
                    r.headMm !== null ? `head ${showLength(r.headMm, "cm")}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {r.note && <p className="mt-0.5 prose-serif-xs text-muted">{r.note}</p>}
              </div>
              <ConfirmButton
                press="none"
                describe={`the measurement from ${fmt(r.measuredOn)}`}
                onConfirm={async () => {
                  const res = await removeGrowth(childId, r.id);
                  router.refresh();
                  return res;
                }}
                className="tap shrink-0 font-mono text-[0.6875rem] text-muted underline underline-offset-4 hover:text-negative"
              />
            </li>
          ))}
        </ul>
      )}

      {open ? (
        <form action={submit} className="mt-4 space-y-3 rounded-lg border border-border bg-bg/40 p-3" data-testid="growth-form">
          <label className="block">
            <span className={label}>Measured on</span>
            <input type="date" name="measuredOn" required defaultValue={today} max={today} suppressHydrationWarning className={`${field} [color-scheme:dark]`} />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className={label}>Weight ({wUnit})</span>
              <input name="weight" inputMode="decimal" placeholder={wUnit === "kg" ? "4.2" : "9.3"} className={field} />
            </label>
            <label className="block">
              <span className={label}>Length ({lUnit})</span>
              <input name="length" inputMode="decimal" placeholder={lUnit === "cm" ? "54.5" : "21.5"} className={field} />
            </label>
            <label className="block">
              <span className={label}>Head (cm)</span>
              <input name="head" inputMode="decimal" placeholder="37" className={field} />
            </label>
          </div>
          <label className="block">
            <span className={label}>Note</span>
            <input name="note" maxLength={GROWTH_NOTE_MAX} placeholder="Optional — what the nurse said" className={field} />
          </label>
          {error && <p className="prose-serif-xs text-negative">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-mono text-sm text-on-accent disabled:opacity-60">
              {pending ? "Keeping…" : "Keep it"}
            </button>
            {sorted.length > 0 && (
              <button type="button" onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center rounded-lg px-3 font-mono text-sm text-muted hover:text-ink">
                Not now
              </button>
            )}
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-accent/60 px-4 font-mono text-xs text-accent hover:bg-accent/[0.06]"
        >
          Add a measurement
        </button>
      )}

      <p className="mt-3 prose-serif-xs text-muted">{GROWTH_SAID}</p>
    </div>
  );
}
