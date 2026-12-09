/**
 * A doula's lessons — the plain rules. No database, so pages, actions and
 * the browser can all use them.
 *
 * ── What a lesson is ─────────────────────────────────────────────────────
 * Something she teaches, written once and sent to as many families as she
 * likes: an article in her own words (with a picture if she wants one — a
 * chart of the stages of labour, a diagram of positions), a video (uploaded,
 * or a YouTube or Vimeo link), a link to a page elsewhere, a PDF handout, or
 * a checklist the family can tick.
 *
 * ── Whose words ──────────────────────────────────────────────────────────
 * Hers. Oyun shows what she wrote as she wrote it, labelled as from her, and
 * adds no medical claims of its own. Material she uploads or links is hers to
 * have the right to share.
 *
 * ── Who in the family it is for ──────────────────────────────────────────
 * MOTHER, PARTNER or BOTH. Her partner sees anything only if the mother let
 * him in (DoulaLink.partnerSees). See lessonVisibleTo.
 *
 * ── Faith ────────────────────────────────────────────────────────────────
 * She can mark a lesson as including faith content — prayer in labour, a
 * blessing for the birth. A reader who chose Oyun with faith sees it as any
 * other. A reader who chose it without sees it folded away and labelled,
 * opened only if they choose: never hidden from them, never shown by
 * surprise, and the doula is never told who chose what. See faithFold.
 */
import { isGeneral } from "@/lib/voice";

export const LESSON_KINDS = [
  { key: "ARTICLE", label: "Article", hint: "Your own words, with a picture if you like." },
  { key: "VIDEO", label: "Video", hint: "Upload one, or paste a YouTube or Vimeo link." },
  { key: "LINK", label: "Link", hint: "A page elsewhere worth reading." },
  { key: "FILE", label: "Handout", hint: "A PDF to read, print or keep." },
  { key: "CHECKLIST", label: "Checklist", hint: "Things for the family to tick off." },
] as const;
export type LessonKind = (typeof LESSON_KINDS)[number]["key"];
export const isLessonKind = (v: unknown): v is LessonKind => LESSON_KINDS.some((k) => k.key === v);
export const kindLabel = (k: string) => LESSON_KINDS.find((x) => x.key === k)?.label ?? "Lesson";

export const AUDIENCES = [
  { key: "BOTH", label: "Both of them" },
  { key: "MOTHER", label: "The mother" },
  { key: "PARTNER", label: "Her partner" },
] as const;
export type Audience = (typeof AUDIENCES)[number]["key"];
export const isAudience = (v: unknown): v is Audience => AUDIENCES.some((a) => a.key === v);

export const TITLE_MAX = 140;
export const BODY_MAX = 12000;
export const NOTE_MAX = 600;
export const CHECK_ITEMS_MAX = 40;
export const CHECK_ITEM_MAX = 160;

/** May this family member see a lesson meant for this audience? */
export function lessonVisibleTo(audience: string, role: string, partnerSees: boolean): boolean {
  if (role === "MOTHER") return audience !== "PARTNER";
  if (role === "PARTNER") return partnerSees && audience !== "MOTHER";
  return false;
}

/** Whether this reader sees the lesson folded away and labelled. */
export function faithFold(lessonFaith: boolean, readerVoice: string | null | undefined): boolean {
  return lessonFaith && isGeneral(readerVoice);
}

/** The label on a folded lesson. Plain words for a plain reader. */
export const FAITH_FOLD_LABEL = "Includes faith content — open it if you would like to";

/** A blob address from this app's storage, or null. */
export function cleanBlobUrl(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s.startsWith("https://") && s.includes("vercel-storage.com") && s.length <= 600 ? s : null;
}

/** A web address she typed, https only, or null. */
export function cleanLink(v: unknown): string | null {
  const raw = String(v ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString().slice(0, 600);
  } catch {
    return null;
  }
}

/**
 * A YouTube or Vimeo page, as an address to embed — or null for anything
 * else, which is shown as a link out instead. YouTube's privacy-enhanced
 * domain, so watching does not follow the family around the web.
 */
export function embedFor(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.searchParams.get("v") ?? (u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] ?? null);
  }
  if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const v = u.pathname.match(/(\d{5,12})/)?.[1];
    if (v) return `https://player.vimeo.com/video/${v}`;
  }
  return null;
}

/** "video" or "pdf" or "image", from an uploaded file's address. */
export function mediaKind(url: string | null | undefined): "video" | "pdf" | "image" | null {
  if (!url) return null;
  const path = url.split("?")[0].toLowerCase();
  if (/\.(mp4|mov|m4v|webm|3gp|mkv)$/.test(path)) return "video";
  if (/\.pdf$/.test(path)) return "pdf";
  if (/\.(jpe?g|png|webp|gif|heic|heif)$/.test(path)) return "image";
  return null;
}

export type Block = { kind: "h"; text: string } | { kind: "p"; text: string } | { kind: "ul"; items: string[] };

/**
 * Her words, in blocks: "## " starts a heading, "- " a list item, a blank
 * line a new paragraph. Nothing else is interpreted — no HTML, no markup to
 * break — so what she typed is what the family reads.
 */
export function blocksOf(body: string | null | undefined): Block[] {
  const out: Block[] = [];
  const lines = String(body ?? "").replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join("\n") });
    if (list.length) out.push({ kind: "ul", items: list });
    para = [];
    list = [];
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^#{1,3}\s+/.test(line)) {
      flush();
      out.push({ kind: "h", text: line.replace(/^#{1,3}\s+/, "") });
    } else if (/^\s*[-•*]\s+/.test(line)) {
      if (para.length) {
        out.push({ kind: "p", text: para.join("\n") });
        para = [];
      }
      list.push(line.replace(/^\s*[-•*]\s+/, ""));
    } else {
      if (list.length) {
        out.push({ kind: "ul", items: list });
        list = [];
      }
      para.push(line);
    }
  }
  flush();
  return out;
}

export type LessonInput = {
  title: string;
  kind: LessonKind;
  body: string | null;
  url: string | null;
  mediaUrl: string | null;
  imageUrl: string | null;
  checklist: string[];
  faith: boolean;
  audience: Audience;
  draft: boolean;
};

/** True when her words are headings and nothing else — a starter not yet written. */
export function isOnlyHeadings(body: string | null | undefined): boolean {
  const b = blocksOf(body);
  return b.length > 0 && b.every((x) => x.kind === "h");
}

/** What came in from her form, made safe — or the reason it cannot be saved. */
export function cleanLesson(raw: Record<string, unknown>): { ok: true; data: LessonInput } | { ok: false; error: string } {
  const title = String(raw.title ?? "").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
  if (!title) return { ok: false, error: "Give it a title." };
  const kind = isLessonKind(raw.kind) ? raw.kind : "ARTICLE";
  const body = String(raw.body ?? "").replace(/\r\n?/g, "\n").trim().slice(0, BODY_MAX) || null;
  const url = cleanLink(raw.url);
  if (String(raw.url ?? "").trim() && !url) return { ok: false, error: "That link does not look like a web address." };
  const mediaUrl = cleanBlobUrl(raw.mediaUrl);
  const imageUrl = cleanBlobUrl(raw.imageUrl);
  const checklist = (Array.isArray(raw.checklist) ? raw.checklist : String(raw.checklist ?? "").split("\n"))
    .map((x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, CHECK_ITEM_MAX))
    .filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i)
    .slice(0, CHECK_ITEMS_MAX);
  if (raw.draft !== true) {
    if (kind === "VIDEO" && !url && mediaKind(mediaUrl) !== "video") return { ok: false, error: "Upload the video, or paste its link." };
    if (kind === "LINK" && !url) return { ok: false, error: "Paste the link." };
    if (kind === "FILE" && mediaKind(mediaUrl) !== "pdf") return { ok: false, error: "Upload the PDF." };
    if (kind === "CHECKLIST" && checklist.length === 0) return { ok: false, error: "Add at least one thing to tick." };
    if (kind === "ARTICLE" && !body && !imageUrl) return { ok: false, error: "Write something, or add a picture." };
    if (kind === "ARTICLE" && body && isOnlyHeadings(body) && !imageUrl) return { ok: false, error: "Write something under your headings, or keep it as still being written." };
  }
  return {
    ok: true,
    data: {
      title,
      kind,
      body,
      url: kind === "VIDEO" || kind === "LINK" ? url : null,
      mediaUrl: kind === "VIDEO" || kind === "FILE" ? mediaUrl : null,
      imageUrl,
      checklist: kind === "CHECKLIST" ? checklist : [],
      faith: raw.faith === true || raw.faith === "on",
      audience: isAudience(raw.audience) ? raw.audience : "BOTH",
      draft: raw.draft === true,
    },
  };
}

/** The words a bell says for a lesson, for one reader. A folded lesson's title is not said aloud. */
export function lessonNotice(doulaFirst: string, title: string, folded: boolean): { title: string; body: string } {
  return folded
    ? { title: `${doulaFirst} sent you a lesson`, body: "It includes faith content. Open it if you would like to." }
    : { title: `${doulaFirst} sent you a lesson`, body: title };
}
