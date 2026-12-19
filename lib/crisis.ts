/**
 * Lightweight keyword tripwires for emergencies, loss, and the moments a
 * person may not be safe. This is a UI safety net — never the only one;
 * Agbebi's system prompt also refuses to act as a doctor and names the same
 * dangers. When tripped, the chat surfaces a calm, non-dismissive banner.
 *
 * ── Order matters ────────────────────────────────────────────────────────
 * One message can say several things ("since we lost the baby I want to end
 * it all"). The banner shows the one that most needs a person right now, so
 * the checks run from the most urgent down: someone's life first, then a
 * baby who is unwell, then her body, then grief.
 *
 * ── After the birth ──────────────────────────────────────────────────────
 * Nothing here is gated on stage: the same chat serves pregnancy and the
 * first 24 months, and a newborn emergency or a dark postnatal week must
 * trip it whenever it is typed. The pregnancy-only words (contractions,
 * waters) are harmless to match later; a false banner is cheap, a missed
 * one is not.
 */

/** Thoughts of suicide or of hurting herself. */
const SELF_HARM_PATTERNS: RegExp[] = [
  /\b(kill|hurt|harm|cut) (my ?self|myself)\b/i,
  /\bsuicid(e|al)\b/i,
  /\b(want|wanting|going|plan(ning)?) to die\b/i,
  /\bwish (i|I) (was|were) dead\b/i,
  /\b(better off|be better) (dead|without me)\b/i,
  /\bend (it all|my life)\b/i,
  /\b(don'?t|do not) want to (be here|live|wake up|exist)( any ?more)?\b/i,
  /\bno (reason|point) (to|in) (live|living|going on)\b/i,
  /\bcan'?t go on\b/i,
  /\btake my (own )?life\b/i,
  /\boverdose\b/i,
];

/**
 * Thoughts of harming the baby. Kept apart from self-harm only so the banner
 * can say the one practical thing first: put the baby down somewhere safe.
 */
const HARM_BABY_PATTERNS: RegExp[] = [
  /\b(hurt|harm|kill|shake|smother|suffocate|drown) (the|my|our|this) (baby|child|son|daughter|little one)\b/i,
  /\bthoughts? (of|about) (hurting|harming|killing) (the|my|our) (baby|child)\b/i,
  /\b(think|thinking|thought) (of|about) (hurting|harming|killing|shaking) (the|my|our|this) (baby|child|son|daughter|little one)\b/i,
  /\b(want|wanted|urge) to (hurt|harm|shake) (him|her|the baby|my baby)\b/i,
  /\b(scared|afraid|frightened) (i|I)('ll| will| might) (hurt|harm) (the|my|our) baby\b/i,
];

/**
 * An infant who may be seriously unwell. These are the "call now" signs
 * from lib/when-to-call.ts, in the words a frightened parent types.
 */
const INFANT_PATTERNS: RegExp[] = [
  /\b(baby|he|she|newborn|little one)('s| is)? (not|isn'?t|stopped) breathing\b/i,
  /\b(stopped|not|isn'?t) breathing\b/i,
  /\b(lips|face|skin) (are |is |look(s|ing)? |went |turn(ed|ing)? )?(blue|grey|gray)\b/i,
  /\b(blue|grey|gray)(ish)? (lips|face|skin)\b/i,
  /\b(seizure|having a fit|(baby|he|she|newborn|little one)('s| is| was)? (keeps |started |been )?fitting|convuls)/i,
  /\b(baby|he|she|newborn|little one)('s| is)? (is |seems |feels |went |gone |so |very )?(floppy|limp)\b/i,
  /\bunresponsive\b/i,
  /\b(won'?t|can'?t|cannot|will not) (wake|stay awake|rouse)\b/i,
  /\bhard to wake\b/i,
  /\b(newborn|baby|infant)('s)? (has a |with a |running a )?(fever|temperature|temp)\b/i,
  /\b(baby|he|she|newborn|little one)('s| is| was)? chok(ed|ing)\b/i,
  /\bchoking on\b/i,
  /\bnot feeding\b.*\b(hours|all day)\b/i,
];

/** Her own body, in pregnancy or soon after. */
const EMERGENCY_PATTERNS: RegExp[] = [
  /\b(heavy|severe|lots of|won'?t stop) bleed/i,
  /\bbleeding (a lot|heavily|badly)\b/i,
  /\b(severe|intense|unbearable|sharp) (pain|cramp)/i,
  /\bcan'?t feel (the )?(baby|kicks?|movement)/i,
  /\b(reduced|less|no) (fetal )?(movement|kicks?)\b/i,
  /\bwater(s)? broke\b/i,
  /\b(blurr?ed|blurry|double) vision\b/i,
  /\bsevere headache\b/i,
  /\bfever\b/i,
  /\bcontractions\b/i,
  /\bfaint(ed|ing)?\b/i,
  /\bcan'?t breathe\b/i,
];

/**
 * Severe low mood, most often after the birth. Not an emergency by itself,
 * but not a thing to answer with a verse and move on: it needs her midwife,
 * health visitor or doctor this week, and somebody told today.
 */
const LOW_MOOD_PATTERNS: RegExp[] = [
  /\b(postnatal|postpartum|post-natal|post-partum) (depression|psychosis|anxiety)\b/i,
  /\b(hopeless|worthless|numb|empty) (all the time|every day|constantly)\b/i,
  /\bfeel(ing)? (so )?(hopeless|worthless)\b/i,
  /\b(can'?t|cannot) stop crying\b/i,
  /\b(can'?t|cannot) (cope|do this) any ?more\b/i,
  /\b(don'?t|do not) (love|feel anything for|want) (the|my) baby\b/i,
  /\b(bad|terrible|a) mother\b.*\b(better off|without me)\b/i,
  /\bhaven'?t slept in days\b/i,
  /\b(hearing|seeing) things\b/i,
];

const LOSS_PATTERNS: RegExp[] = [
  /\bmiscarr(y|ied|iage|ying)\b/i,
  /\bstill\s?birth\b/i,
  /\blost (the|my|our) baby\b/i,
  /\bno heartbeat\b/i,
  /\bbaby (has )?died\b/i,
  /\bpregnancy loss\b/i,
];

export type CrisisKind =
  | "selfharm"
  | "harmbaby"
  | "infant"
  | "emergency"
  | "lowmood"
  | "loss"
  | null;

export function detectCrisis(text: string): CrisisKind {
  if (SELF_HARM_PATTERNS.some((r) => r.test(text))) return "selfharm";
  if (HARM_BABY_PATTERNS.some((r) => r.test(text))) return "harmbaby";
  if (INFANT_PATTERNS.some((r) => r.test(text))) return "infant";
  if (EMERGENCY_PATTERNS.some((r) => r.test(text))) return "emergency";
  if (LOW_MOOD_PATTERNS.some((r) => r.test(text))) return "lowmood";
  if (LOSS_PATTERNS.some((r) => r.test(text))) return "loss";
  return null;
}

/** Most urgent first — the same order detectCrisis checks in. */
const URGENCY: Exclude<CrisisKind, null>[] = [
  "selfharm",
  "harmbaby",
  "infant",
  "emergency",
  "lowmood",
  "loss",
];

/** True when `a` should replace the banner already showing for `b`. */
export function moreUrgent(a: Exclude<CrisisKind, null>, b: CrisisKind): boolean {
  if (!b) return true;
  return URGENCY.indexOf(a) <= URGENCY.indexOf(b);
}
