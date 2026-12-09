import { isGeneral } from "@/lib/voice";

/**
 * The plain rules for doulas — no database, so pages, actions and the
 * browser can all use them. The reasoning is at the top of lib/doula.ts.
 */

/** No 0/O, 1/I/L, so a code read aloud or off a card is not misheard. */
export const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** What was typed, as a doula code — or null. Forgiving of case, spaces and dashes. */
export function normaliseDoulaCode(raw: string): string | null {
  const s = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length !== 7 || s[0] !== "D" || ![...s.slice(1)].every((ch) => ALPHABET.includes(ch))) return null;
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}

/** "Funke Adeyemi · Gentle Births · Lagos" */
export function doulaLine(d: { displayName: string; practice: string | null; area?: string | null }): string {
  return [d.displayName, d.practice, d.area].filter((x) => x && String(x).trim()).join(" · ");
}

/**
 * The doula links this person may see as a family member: the mother sees all
 * of them; her partner sees those she let him into; nobody else sees any.
 */
export function visibleToFamily<T extends { partnerSees: boolean }>(links: T[], role: string): T[] {
  if (role === "MOTHER") return links;
  if (role === "PARTNER") return links.filter((l) => l.partnerSees);
  return [];
}

export type ShareFlags = {
  partnerSees: boolean;
  shareBirthPrep: boolean;
  shareAppointments: boolean;
  shareHealth: boolean;
  shareLabour: boolean;
};

/** Read sharing choices from a form or a plain object, as booleans. */
export function readShareFlags(src: FormData | Record<string, unknown>): ShareFlags {
  const get = (k: string) => (src instanceof FormData ? src.get(k) === "on" || src.get(k) === "true" : src[k] === true);
  return {
    partnerSees: get("partnerSees"),
    shareBirthPrep: get("shareBirthPrep"),
    shareAppointments: get("shareAppointments"),
    shareHealth: get("shareHealth"),
    shareLabour: get("shareLabour"),
  };
}

/** What she is choosing, in her words, for the one screen where she chooses it. */
export const SHARE_CHOICES: { key: keyof ShareFlags; label: string; detail: string; suggested: boolean }[] = [
  {
    key: "partnerSees",
    label: "My partner joins in",
    detail: "He sees what your doula sends and can message her. He never changes what is shared.",
    suggested: true,
  },
  {
    key: "shareBirthPrep",
    label: "My birth preferences and hospital bag",
    detail: "So she knows what you hope for on the day.",
    suggested: true,
  },
  {
    key: "shareAppointments",
    label: "My appointments and scans",
    detail: "What is coming up, and what came of each visit.",
    suggested: true,
  },
  {
    key: "shareHealth",
    label: "My health report",
    detail: "Home readings, medicines and tests, as your doctor's report shows them.",
    suggested: false,
  },
  {
    key: "shareLabour",
    label: "My contractions, on the day",
    detail: "When you time contractions in Oyun, she sees them as they happen and is told when you start.",
    suggested: false,
  },
];

/** Clean a free-text field from a form: trimmed, bounded, null when empty. */
export function cleanText(v: unknown, max: number, keepLines = false): string | null {
  let s = String(v ?? "").replace(/\r\n?/g, "\n").trim();
  s = keepLines ? s.replace(/\n{3,}/g, "\n\n") : s.replace(/\s+/g, " ");
  s = s.slice(0, max);
  return s ? s : null;
}

/** A web address she typed, made safe: https only, or null. */
export function cleanWebsite(v: unknown): string | null {
  const raw = String(v ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString().slice(0, 300);
  } catch {
    return null;
  }
}

/**
 * Said to a doula when she sets up, and on her profile: how Oyun will speak
 * to her, carried over from the account she already has.
 */
export function doulaVoiceNote(voice: string | null | undefined, isNewAccount: boolean): string {
  if (isNewAccount) return "";
  return isGeneral(voice)
    ? "Oyun speaks to you without religious content, and your doula pages will too. You can change this in Settings."
    : "Oyun speaks to you with Christian faith, and your doula pages will too. You can change this in Settings.";
}

// ── Messages and visit notes ─────────────────────────────────────────────

export const MESSAGE_MAX = 2000;
export const VISIT_MAX = 6000;

/** A message as typed, tidied — or null if there is nothing to send. */
export function cleanMessage(v: unknown, max = MESSAGE_MAX): string | null {
  const s = String(v ?? "").replace(/\r\n?/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim().slice(0, max);
  return s || null;
}

/**
 * What a bell says about a message. Only who it is from — never what it
 * says: a notification can travel through a phone maker's push service, and
 * what a family tells their doula stays in Oyun.
 */
export function messageNotice(fromFirst: string): { title: string; body: string } {
  return { title: `${fromFirst} sent you a message`, body: "Open Oyun to read it." };
}

/** A day typed as "2027-03-04", as midday UTC — the same day everywhere. */
export function cleanVisitDay(v: unknown): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? "").trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== +m[3]) return null;
  return d;
}

/** Contractions after a gap this long are labour starting (again), worth telling her doula. */
export const LABOUR_GAP_MS = 2 * 3_600_000;

/** Is this new contraction the first after a gap — the moment to tell her doula? */
export function labourStarting(previousStart: Date | null | undefined, thisStart: Date): boolean {
  return !previousStart || thisStart.getTime() - previousStart.getTime() > LABOUR_GAP_MS;
}
