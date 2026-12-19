/**
 * A child's growth — the numbers the clinic reads out, kept by the family.
 *
 * ── What this is careful about ───────────────────────────────────────────
 * No percentiles and no "on track". Which chart a clinic plots against (the
 * WHO standard, a national chart, a chart for babies born early) differs by
 * country and by child, and a line drawn against the wrong one frightens
 * people for nothing. The family's own numbers, over the child's own age, and
 * the sentence that their clinic can plot these on the child's own chart.
 *
 * Stored in grams and millimetres, so a pound or an inch typed in is never
 * rounded twice. No database here.
 */

export const LB_G = 453.59237;
export const IN_MM = 25.4;

export type WeightUnit = "kg" | "lb";
export type LengthUnit = "cm" | "in";

export const GROWTH_NOTE_MAX = 300;
/** More than two years of weekly weighing; past it, nothing new is kept. */
export const GROWTH_MAX = 200;

export const GROWTH_SAID =
  "Your clinic can plot these on your child's own chart. Oyun keeps the numbers; it does not judge them.";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export interface GrowthInput {
  measuredOn: string;
  weight?: unknown;
  weightUnit?: unknown;
  length?: unknown;
  lengthUnit?: unknown;
  head?: unknown;
  note?: unknown;
}

export interface CleanGrowth {
  measuredOn: Date;
  weightG: number | null;
  lengthMm: number | null;
  headMm: number | null;
  note: string | null;
}

/**
 * A measurement as typed, made safe. Generous ranges — a baby born very
 * early weighs under a kilo, a two-year-old may be over twenty — but a typo
 * of an extra nought is refused with words a tired parent can act on.
 */
export function cleanGrowth(raw: GrowthInput, now = new Date()): { ok: true; data: CleanGrowth } | { ok: false; error: string } {
  const day = String(raw.measuredOn ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: "Which day was it measured?" };
  const measuredOn = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(measuredOn.getTime())) return { ok: false, error: "Which day was it measured?" };
  if (measuredOn.getTime() > now.getTime() + 36 * 3600_000) return { ok: false, error: "That day is still ahead." };

  const w = num(raw.weight);
  const l = num(raw.length);
  const h = num(raw.head);
  const weightG = w === null ? null : Math.round(raw.weightUnit === "lb" ? w * LB_G : w * 1000);
  const lengthMm = l === null ? null : Math.round(raw.lengthUnit === "in" ? l * IN_MM : l * 10);
  const headMm = h === null ? null : Math.round(h * 10);

  if (weightG !== null && (weightG < 300 || weightG > 30_000))
    return { ok: false, error: raw.weightUnit === "lb" ? "Weight should be between 0.7 and 66 lb." : "Weight should be between 0.3 and 30 kg." };
  if (lengthMm !== null && (lengthMm < 200 || lengthMm > 1300))
    return { ok: false, error: raw.lengthUnit === "in" ? "Length should be between 8 and 51 inches." : "Length should be between 20 and 130 cm." };
  if (headMm !== null && (headMm < 180 || headMm > 600)) return { ok: false, error: "Head size should be between 18 and 60 cm." };

  const note = typeof raw.note === "string" && raw.note.trim() ? raw.note.trim().slice(0, GROWTH_NOTE_MAX) : null;
  if (weightG === null && lengthMm === null && headMm === null) return { ok: false, error: "Add a weight, a length or a head size." };
  return { ok: true, data: { measuredOn, weightG, lengthMm, headMm, note } };
}

/** 4210 g → "4.21 kg" or "9 lb 4.5 oz". */
export function showWeight(g: number, unit: WeightUnit): string {
  if (unit === "kg") return `${(g / 1000).toFixed(g < 10_000 ? 2 : 1)} kg`;
  const totalOz = g / (LB_G / 16);
  const lb = Math.floor(totalOz / 16);
  const oz = Math.round((totalOz - lb * 16) * 10) / 10;
  return oz >= 16 ? `${lb + 1} lb 0 oz` : `${lb} lb ${oz} oz`;
}

/** 545 mm → "54.5 cm" or "21.5 in". */
export function showLength(mm: number, unit: LengthUnit): string {
  return unit === "cm" ? `${(mm / 10).toFixed(1)} cm` : `${(mm / IN_MM).toFixed(1)} in`;
}

/** Age in months, to a tenth, on a day — for the chart's line. */
export function ageMonths(birth: Date, on: Date): number {
  return Math.round(((on.getTime() - birth.getTime()) / (30.4375 * 86_400_000)) * 10) / 10;
}
