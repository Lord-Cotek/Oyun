/**
 * A child's jabs — the family's own list, ticked off as they are given.
 *
 * ── Why there is no schedule here ────────────────────────────────────────
 * Every country has its own: which vaccines, how many doses, at which ages,
 * and they change. Oyun's families are in Lagos, Nairobi, Mumbai, Toronto,
 * Dubai and Singapore, and any one schedule would be wrong for most of them.
 * So the list is what their clinic's card says, typed in by them.
 *
 * "Start from a common list" is only a head start: the set the World Health
 * Organization recommends for every child, by name, with a date suggested
 * from the birth date and clearly marked to be set to the clinic's card. It
 * is not advice and it is not their schedule. No database here.
 */

export const JAB_NAME_MAX = 120;
export const JAB_NOTE_MAX = 300;
/** Plenty for two years of any country's schedule. */
export const JAB_MAX = 80;

export const JAB_SUGGESTED_NOTE = "Suggested from the birth date — set this to your clinic's card.";

export const JAB_SAID =
  "Schedules differ from country to country, and your clinic's card is the one to follow. Ask your doctor, nurse or clinic about anything missing or different.";

/** The WHO-recommended set for every child, by the age usually given (in days). */
export const COMMON_JABS: { name: string; days: number; when: string }[] = [
  { name: "BCG", days: 0, when: "At birth" },
  { name: "Hepatitis B (birth dose)", days: 0, when: "At birth" },
  { name: "Polio (OPV, birth dose)", days: 0, when: "At birth" },
  { name: "DTP-HepB-Hib (pentavalent) 1", days: 42, when: "6 weeks" },
  { name: "Polio 1", days: 42, when: "6 weeks" },
  { name: "Pneumococcal (PCV) 1", days: 42, when: "6 weeks" },
  { name: "Rotavirus 1", days: 42, when: "6 weeks" },
  { name: "DTP-HepB-Hib (pentavalent) 2", days: 70, when: "10 weeks" },
  { name: "Polio 2", days: 70, when: "10 weeks" },
  { name: "Pneumococcal (PCV) 2", days: 70, when: "10 weeks" },
  { name: "Rotavirus 2", days: 70, when: "10 weeks" },
  { name: "DTP-HepB-Hib (pentavalent) 3", days: 98, when: "14 weeks" },
  { name: "Polio 3", days: 98, when: "14 weeks" },
  { name: "Pneumococcal (PCV) 3", days: 98, when: "14 weeks" },
  { name: "Measles or MR 1", days: 274, when: "9 months" },
];

/** A stored calendar day (UTC midnight) back to "2027-03-04". */
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** "4 March 2027" for a stored calendar day. */
export const showDay = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A day typed into a date field, or null. Kept at UTC midnight like every other calendar day. */
export function readDay(v: unknown): Date | null {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
