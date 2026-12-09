import { prisma } from "@/lib/prisma";

/**
 * Doulas in Oyun.
 *
 * ── What a doula is here ─────────────────────────────────────────────────
 * A professional with an account of her own (Doula) and a room of her own
 * (/doula), like a doctor — not a member of a family's circle by being one.
 * She may ALSO be in a family's circle as a friend; the two are kept apart,
 * and nothing in her doula room comes from her place in a circle.
 *
 * Unlike a doctor she teaches. She invites the families she works with, sends
 * them lessons and classes, and reads only what each mother chooses to share.
 *
 * ── How a family and a doula come together ───────────────────────────────
 *   — The doula invites the mother by email. If the mother already has a
 *     confirmed Oyun account the invitation also waits for her in the app.
 *   — Or the mother types the doula's code.
 * Either way the MOTHER accepts, choosing on one screen what the doula may
 * read and whether her partner joins in (DoulaLink). Only she can change it.
 * Either side can end it, and it ends at once.
 *
 * ── What a doula may read, each one the mother's choice ──────────────────
 *   shareBirthPrep     her birth preferences and the hospital bag
 *   shareAppointments  appointments and scans, with what came of them
 *   shareHealth        the health report: readings, medicines, tests
 *   shareLabour        contractions as she times them, on the day
 *   one by one         a mood-check result she shows (MoodCheck.forDoulaAt)
 *   never              letters, the journal, posts, the circle, prayers, the
 *                      registry — anything she has not chosen to share
 *
 * Every opening is recorded (DoulaView) and shown to the mother.
 *
 * ── Faith ────────────────────────────────────────────────────────────────
 * A doula's own pages follow her own choice (lib/voice.ts), carried over from
 * the account she already had. What she writes is shown as she wrote it; the
 * words Oyun puts around it follow each reader. See doulaVoiceNote.
 */

export {
  normaliseDoulaCode,
  doulaLine,
  visibleToFamily,
  readShareFlags,
  SHARE_CHOICES,
  cleanText,
  cleanWebsite,
  doulaVoiceNote,
  type ShareFlags,
} from "@/lib/doula-rules";
import { ALPHABET } from "@/lib/doula-rules";

function randomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const c = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `D${c.slice(0, 2)}-${c.slice(2)}`;
}

/** A fresh, unused doula code: "DK7-3PMQ". Starts with D so it is never taken for a clinic code. */
export async function newDoulaCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = randomCode();
    const taken = await prisma.doula.findUnique({ where: { code }, select: { id: true } });
    if (!taken) return code;
  }
  throw new Error("Could not find a free doula code");
}

export async function doulaOf(userId: string) {
  return prisma.doula.findUnique({ where: { userId } });
}

/**
 * A doula's access to one family — the single gate every doula page and
 * action asks first. Null unless this person keeps the doula account the link
 * was made with, and the link has not ended.
 */
export async function doulaAccess(userId: string, linkId: string) {
  const link = await prisma.doulaLink.findUnique({
    where: { id: String(linkId ?? "").slice(0, 64) },
    include: {
      doula: true,
      journey: {
        select: {
          id: true,
          dueDate: true,
          babyCount: true,
          status: true,
          babyName: true,
          ownerId: true,
          owner: { select: { name: true, email: true } },
        },
      },
    },
  });
  if (!link || link.endedAt || link.doula.userId !== userId) return null;
  return link;
}

/** The doulas a journey works with now. */
export async function liveDoulasForJourney(journeyId: string) {
  return prisma.doulaLink.findMany({
    where: { journeyId, endedAt: null },
    include: { doula: true },
    orderBy: { createdAt: "asc" },
  });
}
