import { type Role } from "@prisma/client";
import { unsubHeaders, unsubPageUrl, type UnsubKind } from "@/lib/unsubscribe";
import { autolinkHtml } from "@/lib/linkify";
import { PROMISE_SHORT } from "@/lib/promise";
import { LINK_META, cleanUrl, linkLabel, toLinkKind, type LinkLike } from "@/lib/invite-links";
import { weeklyGreeting, type DigestSection } from "@/lib/weekly-digest";

/**
 * Email via the Resend HTTP API (uses RESEND_API_KEY directly — no SMTP).
 * All sends are best-effort: if the key or from-address is missing, or Resend
 * errors, we log and return false rather than throwing, so a failed email
 * never breaks sign-up or invites.
 */
/**
 * Resend's own endpoint unless something says otherwise. Overridable so the
 * send path can be exercised for real against a local sink — the alternative
 * is testing everything around the email and hoping about the email itself —
 * and so a self-hosted deployment can point at its own relay.
 */
const RESEND_ENDPOINT =
  process.env.RESEND_ENDPOINT ?? "https://api.resend.com/emails";
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://oyun.cotek.app";

function fromAddress(): string {
  return process.env.EMAIL_FROM ?? "Agbebi <agbebi@oyun.cotek.app>";
}

/**
 * Write down that an email happened.
 *
 * ── What is kept, and what is deliberately not ───────────────────────────
 * The kind, the address, whether the provider took it, and why not. NOT the
 * subject and NOT the body: a subject carries a child's name or the first
 * line of an entry, and a log an operator reads all day is the last place
 * those belong. "An invitation went to this address at 14:02 and Resend
 * refused it: domain not verified" answers the only question support is ever
 * actually asked, without opening anything.
 *
 * ── It must never be able to break a send ────────────────────────────────
 * Everything here is inside a catch that does nothing. A logging table that
 * takes the sign-up email down with it when the database is busy is worse
 * than having no log at all — so if this fails, the email still went.
 */
async function recordDelivery(kind: string, to: string, ok: boolean, error?: string) {
  try {
    const { prisma } = await import("@/lib/prisma");
    await prisma.emailDelivery.create({
      data: { kind, to, ok, error: error ? error.slice(0, 300) : null },
    });
  } catch {
    // Deliberately silent. See above.
  }
}

/**
 * One request to the mail provider, kept inside its speed limit.
 *
 * ── Why ──────────────────────────────────────────────────────────────────
 * The provider takes ten requests a second and answers the eleventh with
 * 429 "Too many requests". The weekly email goes to everybody one after
 * another, and on a fast day three of forty were refused that way: nothing
 * was wrong with the emails or the addresses, they were simply sent too
 * quickly. (The second sweep half an hour later picks such people up, but
 * the log said "refused" and an email that should have gone at one went at
 * half past.)
 *
 * So two things, both small. Sends from this server are spaced a little
 * apart, which keeps a long run under the limit by itself. And if the
 * provider still says slow down — another job may be sending at the same
 * moment — the same request is tried again after the pause it asks for,
 * twice at most. Only 429 is retried: it means "not yet", so nothing was
 * sent and there is nothing to send twice. Any other refusal is final.
 */
const MAIL_GAP_MS = 130;
let nextMailSlot = 0;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function postMail(url: string, apiKey: string, body: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const now = Date.now();
    const wait = Math.max(0, nextMailSlot - now);
    nextMailSlot = Math.max(now, nextMailSlot) + MAIL_GAP_MS;
    if (wait) await pause(wait);
    const res = await fetch(url, {
      // Never cached. Next.js caches fetch() by default, and two identical
      // emails used to come back as the first one's "sent" without a
      // request leaving the building — a resend, or a retry after the
      // provider refused, was silently swallowed.
      cache: "no-store",
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body,
    });
    if (res.status !== 429 || attempt >= 2) return res;
    const asked = Number(res.headers.get("retry-after"));
    await res.text().catch(() => "");
    await pause(Math.min(2500, Number.isFinite(asked) && asked > 0 ? asked * 1000 : 700 * (attempt + 1)));
  }
}

async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Which template this is. Named in code — never anything a user typed. */
  kind: string;
  /**
   * For an optional email: whose it is and which switch it answers to. Adds
   * the one-click headers and a line at the foot — see lib/unsubscribe.ts.
   */
  unsubscribe?: { userId: string; kind: UnsubKind };
  /** Where a reply should go, when it is somebody's own message. */
  replyTo?: string;
  /** Files, already base64. Only the doctor's report uses these. */
  attachments?: { filename: string; content: string; contentType: string }[];
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("[email] RESEND_API_KEY not set — skipping send.");
    await recordDelivery(opts.kind, opts.to, false, "no mail provider configured");
    return false;
  }
  let html = opts.html;
  let text = opts.text;
  let headers: Record<string, string> | undefined;
  if (opts.unsubscribe) {
    const { userId, kind } = opts.unsubscribe;
    const page = unsubPageUrl(SITE_URL, userId, kind);
    headers = unsubHeaders(SITE_URL, userId, kind);
    const what = kind === "weekly" ? "the weekly email" : "emails like this";
    const foot = `<div style="text-align:center;font-size:11px;line-height:1.6;color:#8A9099;padding:16px 0 0;">Not wanted? <a href="${page}" style="color:#8A9099;text-decoration:underline;">Stop ${what}</a>.</div>`;
    // Inside the outer band, under the card.
    const at = html.lastIndexOf("</div>");
    html = at >= 0 ? html.slice(0, at) + foot + html.slice(at) : html + foot;
    text = `${text}

—
Stop ${what}: ${page}`;
  }
  try {
    const res = await postMail(
      RESEND_ENDPOINT,
      apiKey,
      JSON.stringify({
        from: fromAddress(),
        to: [opts.to],
        subject: opts.subject,
        html,
        text,
        ...(headers ? { headers } : {}),
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
        ...(opts.attachments?.length ? { attachments: opts.attachments.map((a) => ({ filename: a.filename, content: a.content, content_type: a.contentType })) } : {}),
      }),
    );
    if (!res.ok) {
      const said = await res.text();
      console.error("[email] Resend error", res.status, said);
      await recordDelivery(opts.kind, opts.to, false, `${res.status} ${said}`);
      return false;
    }
    await recordDelivery(opts.kind, opts.to, true);
    return true;
  } catch (err) {
    console.error("[email] send failed", err);
    await recordDelivery(opts.kind, opts.to, false, String(err));
    return false;
  }
}

/**
 * Many emails in one request, for the host's thank-you to every guest.
 *
 * ── Why not a loop over sendEmail ────────────────────────────────────────
 * Forty guests one at a time is forty round trips inside one tap — long
 * enough for a server function to be cut off halfway, leaving a host with
 * no idea who got it — and fast enough to trip the provider's per-second
 * limit. Resend's batch endpoint takes up to a hundred in one call and
 * either accepts the lot or refuses the lot, so the answer is always whole.
 *
 * Returns the addresses that were accepted, so the caller marks exactly
 * those as sent.
 */
const BATCH_MAX = 100;
async function sendEmailBatch(
  items: { to: string; subject: string; html: string; text: string }[],
  kind: string,
): Promise<string[]> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("[email] RESEND_API_KEY not set — skipping batch.");
    for (const i of items) await recordDelivery(kind, i.to, false, "no mail provider configured");
    return [];
  }
  const accepted: string[] = [];
  for (let at = 0; at < items.length; at += BATCH_MAX) {
    const chunk = items.slice(at, at + BATCH_MAX);
    try {
      const res = await postMail(
        `${RESEND_ENDPOINT.replace(/\/+$/, "")}/batch`,
        apiKey,
        JSON.stringify(
          chunk.map((i) => ({
            from: fromAddress(),
            to: [i.to],
            subject: i.subject,
            html: i.html,
            text: i.text,
          })),
        ),
      );
      if (!res.ok) {
        const said = await res.text();
        console.error("[email] Resend batch error", res.status, said);
        for (const i of chunk) await recordDelivery(kind, i.to, false, `${res.status} ${said}`);
        continue;
      }
      for (const i of chunk) {
        await recordDelivery(kind, i.to, true);
        accepted.push(i.to);
      }
    } catch (err) {
      console.error("[email] batch failed", err);
      for (const i of chunk) await recordDelivery(kind, i.to, false, String(err));
    }
  }
  return accepted;
}

const shell = (inner: string) => `
  <div style="background:#0B0E14;padding:32px 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
    <div style="max-width:520px;margin:0 auto;background:#12151D;border:1px solid #232833;border-radius:16px;padding:32px;color:#ECE8DE;">
      <div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;color:#ECE8DE;">Oyun</div>
      <div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#E6A94E;margin-top:4px;">Guided by Agbebi</div>
      <div style="height:1px;background:#232833;margin:20px 0;"></div>
      ${inner}
      <div style="height:1px;background:#232833;margin:24px 0 16px;"></div>
      <div style="font-size:11px;line-height:1.6;color:#8A9099;">
        ${PROMISE_SHORT}
      </div>
    </div>
  </div>`;

export async function sendWelcomeEmail({
  to,
  name,
  voice,
}: {
  to: string;
  name?: string | null;
  /** How they chose to be spoken to — see lib/voice.ts. Faith when absent. */
  voice?: string | null;
}): Promise<boolean> {
  const greeting = name?.trim() ? name.trim() : "friend";
  const general = voice === "GENERAL";
  const opening = general ? `Hello, ${greeting}.` : `Peace to you, ${greeting}.`;
  const about = general
    ? "Welcome to Oyun. We're glad you're here. Oyun walks with you through the whole journey — conception through your child's earliest years — with a word of encouragement for each day and the people who love you close by."
    : "Welcome to Oyun. We're glad you're here. Oyun walks with you through the whole journey — conception through your child's earliest years — with Scripture at the centre, one small faithful step at a time.";
  const closing = general
    ? "One day at a time is enough. You do not have to have it all worked out."
    : '"For you formed my inmost being. You knit me together in my mother’s womb." — Psalm 139:13';
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(opening)}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      ${escapeHtml(about)}
    </p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      Whenever you're ready, sign in and set where you are. Agbebi will meet you there.
    </p>
    <p style="font-size:14px;line-height:1.7;color:#8A9099;margin-top:20px;">
      ${escapeHtml(closing)}
    </p>
  `);
  const text = [
    opening,
    "",
    about,
    "",
    "Sign in whenever you're ready and set where you are. Agbebi will meet you there.",
    "",
    closing,
  ].join("\n");

  return sendEmail({ to, subject: "Welcome to Oyun", html, text, kind: "welcome" });
}

export async function sendPasswordResetEmail({
  to,
  link,
}: {
  to: string;
  link: string;
}): Promise<boolean> {
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">Let's get you back in.</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      We received a request to reset your Oyun password. Click below to choose a
      new one. This link expires in one hour.
    </p>
    <p style="margin:24px 0;">
      <a href="${link}" style="display:inline-block;background:#E6A94E;color:#0B0E14;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">Reset your password</a>
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      If you didn't ask for this, you can safely ignore this email — your password
      won't change. Or paste this link into your browser:<br/>${escapeHtml(link)}
    </p>
  `);
  const text = [
    "We received a request to reset your Oyun password.",
    "",
    `Choose a new password (link expires in 1 hour): ${link}`,
    "",
    "If you didn't ask for this, you can safely ignore this email.",
  ].join("\n");

  return sendEmail({ to, subject: "Reset your Oyun password", html, text, kind: "password-reset" });
}

export async function sendInviteEmail({
  to,
  link,
  motherName,
  role,
}: {
  to: string;
  link: string;
  motherName: string;
  role: Role;
}): Promise<boolean> {
  const roleWord =
    (
      {
        PARTNER: "a partner",
        ACCOUNTABILITY: "an accountability partner",
        FAMILY: "family",
        FRIEND: "a close friend",
      } as Record<string, string>
    )[role] ?? "a partner";
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(motherName)} invited you to walk with them.</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      You're being invited to join their journey on Oyun as ${roleWord}. Your part
      is to support them — Oyun will show you how, right where they are each week.
    </p>
    <p style="margin:24px 0;">
      <a href="${link}" style="display:inline-block;background:#E6A94E;color:#0B0E14;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">Accept the invite</a>
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">Or paste this link into your browser:<br/>${escapeHtml(link)}</p>
  `);
  const text = [
    `${motherName} invited you to join their journey on Oyun as ${roleWord}.`,
    "",
    "Your part is to support them — Oyun will show you how, each week.",
    "",
    `Accept the invite: ${link}`,
  ].join("\n");

  return sendEmail({ to, subject: `${motherName} invited you to walk with them on Oyun`, html, text, kind: "invite" });
}

export async function sendNotificationEmail({
  to,
  userId,
  name,
  title,
  body,
  href,
}: {
  to: string;
  /** Whose email this is, so it can carry its own unsubscribe link. */
  userId?: string;
  name?: string | null;
  title: string;
  body?: string;
  href?: string;
}): Promise<boolean> {
  const link = href ? `${SITE_URL}${href}` : SITE_URL;
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(name?.trim() || "Hello")},</p>
    <p style="font-size:15px;line-height:1.7;color:#ECE8DE;">${escapeHtml(title)}</p>
    ${body ? `<p style="font-size:14px;line-height:1.7;color:#8A9099;">${escapeHtml(body)}</p>` : ""}
    <p style="margin:24px 0;">
      <a href="${link}" style="display:inline-block;background:#E6A94E;color:#0B0E14;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">Open Oyun</a>
    </p>
  `);
  const text = `${title}\n${body ?? ""}\n\nOpen Oyun: ${link}`;
  return sendEmail({ to, subject: title, html, text, kind: "notification", unsubscribe: userId ? { userId, kind: "email" } : undefined });
}

export type { DigestSection } from "@/lib/weekly-digest";

export async function sendWeeklyDigest({
  to,
  userId,
  name,
  subject,
  intro,
  verse,
  sections,
  ctaLabel,
  ctaHref,
  voice,
}: {
  to: string;
  userId?: string;
  name?: string | null;
  subject: string;
  intro: string;
  /** With an empty `ref` it is Oyun's own words, set without quotation marks. */
  verse?: { text: string; ref: string };
  /** How Oyun speaks to the reader — see lib/voice.ts. Faith when absent. */
  voice?: string | null;
  sections: DigestSection[];
  ctaLabel: string;
  ctaHref: string;
}): Promise<boolean> {
  const sectionsHtml = sections
    .map(
      (s) => `
      <div style="margin-top:20px;">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#E6A94E;">${escapeHtml(s.heading)}</div>
        ${s.lines
          .map(
            (l) =>
              `<p style="font-size:14px;line-height:1.7;color:#ECE8DE;margin:6px 0 0;">${escapeHtml(l)}</p>`,
          )
          .join("")}
      </div>`,
    )
    .join("");

  const greeting = weeklyGreeting(voice, name);
  const verseHtml = verse
    ? verse.ref
      ? `<div style="margin-top:20px;padding:16px;border:1px solid #232833;border-radius:12px;">
         <p style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#ECE8DE;margin:0;">&ldquo;${escapeHtml(verse.text)}&rdquo;</p>
         <p style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#E6A94E;margin:8px 0 0;">${escapeHtml(verse.ref)}</p>
       </div>`
      : `<div style="margin-top:20px;padding:16px;border:1px solid #232833;border-radius:12px;">
         <p style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#ECE8DE;margin:0;">${escapeHtml(verse.text)}</p>
       </div>`
    : "";

  const link = `${SITE_URL}${ctaHref}`;
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(greeting)}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">${escapeHtml(intro)}</p>
    ${verseHtml}
    ${sectionsHtml}
    <p style="margin:24px 0 0;">
      <a href="${link}" style="display:inline-block;background:#E6A94E;color:#0B0E14;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">${escapeHtml(ctaLabel)}</a>
    </p>
  `);

  const text = [
    greeting,
    intro,
    verse ? (verse.ref ? `\n"${verse.text}" — ${verse.ref}` : `\n${verse.text}`) : "",
    ...sections.map((s) => `\n${s.heading}\n${s.lines.join("\n")}`),
    `\n${ctaLabel}: ${link}`,
  ].join("\n");

  return sendEmail({ to, subject, html, text, kind: "weekly-digest", unsubscribe: userId ? { userId, kind: "weekly" } : undefined });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * A word to somebody who is coming to a day, and who is not in this app.
 *
 * ── Why these are not `sendNotificationEmail` ────────────────────────────
 * That one ends with a button saying "Open Ìdílé", which for a guest is an
 * invitation to a product they did not ask for. Somebody's cousin sent them a
 * link about a dinner; the only thing this email should offer is that dinner.
 * So the button goes to the invitation, the subject is about the day, and
 * there is no sign-up anywhere in it.
 *
 * It also says, every time and in plain words, why they are receiving it and
 * how to stop — because an address given once to answer one invitation must
 * never start to feel like a list somebody has been put on.
 */
export async function sendGuestDayEmail({
  to,
  name,
  /** "Tomorrow" | "Today" | "The day has moved" — the reason for writing. */
  lead,
  title,
  when,
  where,
  hostName,
  url,
  note,
  links = [],
}: {
  to: string;
  name?: string | null;
  lead: string;
  title: string;
  when: string;
  where?: string | null;
  hostName: string;
  /** Null where there is nothing left to open — a day that has been called off. */
  url: string | null;
  note?: string | null;
  /**
   * The host's useful links — directions, the registry, what to bring. The
   * evening before is exactly when somebody looks for the map pin, so they
   * are in the reminder itself rather than one more tap away. Re-checked
   * here, since an email is a page that cannot be corrected once sent.
   */
  links?: LinkLike[];
}): Promise<boolean> {
  const useful = links
    .map((l) => ({ label: linkLabel(l.kind, l.label), mark: LINK_META[toLinkKind(l.kind)].mark, href: cleanUrl(l.url) }))
    .filter((l): l is { label: string; mark: string; href: string } => l.href !== null);
  // The whole name as they typed it. Taking the first word turns "Auntie Bisi"
  // into "Auntie," which is nobody's name — and a guest wrote down exactly
  // what they want to be called, so there is nothing here worth guessing at.
  const greeting = name?.trim() || "Hello";
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE9DF;">${escapeHtml(greeting)},</p>
    <p style="font-size:13px;letter-spacing:3px;text-transform:uppercase;color:#CF7D43;margin-bottom:4px;">${escapeHtml(lead)}</p>
    <p style="font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:#ECE9DF;margin:0 0 12px;">${escapeHtml(title)}</p>
    <p style="font-size:15px;line-height:1.7;color:#ECE9DF;margin:0;">${escapeHtml(when)}</p>
    ${where ? `<p style="font-size:14px;line-height:1.7;color:#8B9086;margin:4px 0 0;">${escapeHtml(where)}</p>` : ""}
    ${note ? `<p style="font-size:14px;line-height:1.7;color:#ECE9DF;margin-top:16px;">${autolinkHtml(note, "#E6A94E")}</p>` : ""}
    ${
      useful.length > 0
        ? `<p style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#8B9086;margin:20px 0 6px;">Everything you'll need</p>
    ${useful
      .map(
        (l) =>
          `<p style="font-size:14px;line-height:1.6;margin:0 0 6px;">${l.mark} <a href="${escapeHtml(l.href)}" style="color:#E6A94E;">${escapeHtml(l.label)}</a></p>`,
      )
      .join("")}`
        : ""
    }
    ${
      url
        ? `<p style="margin:24px 0;">
      <a href="${url}" style="display:inline-block;background:#CF7D43;color:#120D08;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">See the invitation</a>
    </p>`
        : `<div style="height:24px;"></div>`
    }
    <p style="font-size:12px;line-height:1.7;color:#8B9086;">
      ${
        url
          ? `You are getting this because you told ${escapeHtml(hostName)} you were coming.
      Open the invitation and take your reply back to stop — that removes your
      address with it. It is used for nothing else.`
          : `You are getting this because you told ${escapeHtml(hostName)} you were coming.
      Nothing further will be sent about it, and your address goes with the invitation.`
      }
    </p>
  `);
  // Nulls are the lines that are not there; "" is a paragraph break that is.
  // Filtering on falsiness collapses both and hands somebody a wall of text.
  const text = [
    `${greeting},`,
    "",
    lead.toUpperCase(),
    title,
    when,
    where ?? null,
    note ? "" : null,
    note ?? null,
    useful.length > 0 ? "" : null,
    useful.length > 0 ? "Everything you'll need:" : null,
    ...useful.map((l) => `${l.mark} ${l.label}: ${l.href}`),
    "",
    url ? `See the invitation: ${url}` : null,
    url ? "" : null,
    `You are getting this because you told ${hostName} you were coming.`,
    url
      ? "Open the invitation and take your reply back to stop — that removes your"
      : "Nothing further will be sent about it, and your address goes with the",
    url ? "address with it. It is used for nothing else." : "invitation.",
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  return sendEmail({ to, subject: `${lead} — ${title}`, html, text, kind: "guest-day" });
}


/**
 * The invitation itself, sent to somebody who has no account and may never
 * have heard of this app.
 *
 * ── Why "an invitation from", and not "X has invited you" ────────────────
 * Because a host name is a name they typed, and most of the ones people
 * actually type are plural: "Amara and Chidi", "The Coteks", "the antenatal
 * group". "Amara and Chidi has invited you" is the kind of small wrongness
 * that makes a message look automatic, which is exactly what this one must
 * not look like. A noun phrase is right however many people are in it.
 *
 * ── Why it opens with who it is from and not with the app ────────────────
 * Because this lands in the inbox of somebody who did not ask for it. The
 * first line a stranger reads has to answer "who is this and why have they
 * written to me", and the answer is a person they know, not a product. The
 * app's name appears once, at the bottom, where it belongs.
 *
 * ── Why there is no unsubscribe link ─────────────────────────────────────
 * There is nothing to unsubscribe from. The address was typed once by a
 * host, used for this one message and never written down — so a link
 * promising to remove them from a list would be promising to do something
 * to a list that does not exist. The footer says that plainly instead,
 * which is the true version and the more reassuring one.
 */
export async function sendInvitationEmail({
  to,
  title,
  when,
  where,
  hostName,
  message,
  url,
}: {
  to: string;
  title: string;
  /** Already worded — "Saturday 26 September 2026, 18:00 – 21:00". */
  when: string;
  where?: string | null;
  hostName: string;
  /** The host's own word to whoever opens it. */
  message?: string | null;
  url: string;
}): Promise<boolean> {
  const html = shell(`
    <p style="font-size:13px;letter-spacing:3px;text-transform:uppercase;color:#CF7D43;margin-bottom:4px;">An invitation from ${escapeHtml(hostName)}</p>
    <p style="font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:#ECE9DF;margin:0 0 12px;">${escapeHtml(title)}</p>
    <p style="font-size:15px;line-height:1.7;color:#ECE9DF;margin:0;">${escapeHtml(when)}</p>
    ${where ? `<p style="font-size:14px;line-height:1.7;color:#8B9086;margin:4px 0 0;">${escapeHtml(where)}</p>` : ""}
    ${message ? `<p style="font-size:15px;line-height:1.7;color:#ECE9DF;margin-top:18px;">${autolinkHtml(message, "#E6A94E")}</p>` : ""}
    <p style="margin:24px 0;">
      <a href="${url}" style="display:inline-block;background:#CF7D43;color:#120D08;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">See it and reply</a>
    </p>
    <p style="font-size:12px;line-height:1.7;color:#8B9086;">
      You need no account to open it, and you can simply say whether you are
      coming. ${escapeHtml(hostName)} sent this to your address directly —
      you are not on a list, and nothing else will follow unless you reply.
    </p>
  `);
  const text = [
    `An invitation from ${hostName}.`,
    "",
    title,
    when,
    where ?? null,
    message ? "" : null,
    message ?? null,
    "",
    `See it and reply: ${url}`,
    "",
    "You need no account to open it, and you can simply say whether you are",
    `coming. ${hostName} sent this to your address directly — you are not on a`,
    "list, and nothing else will follow unless you reply.",
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  return sendEmail({
    kind: "invitation",
    to,
    subject: `An invitation from ${hostName} — ${title}`,
    html,
    text,
  });
}

/**
 * The address on an account has changed.
 *
 * ── Why both addresses are told ──────────────────────────────────────────
 * The address IS the account: whoever holds it can reset the password and
 * walk in. So the OLD one is written to as well, and that message matters
 * most — if this was not asked for, it is the only warning its owner will
 * get, and it needs to say plainly what to do about it.
 */
export async function sendAddressChangedEmail({
  to,
  from,
  next,
  wasOld,
}: {
  to: string;
  from: string;
  next: string;
  /** True for the message going to the address being left behind. */
  wasOld: boolean;
}): Promise<boolean> {
  const line = wasOld
    ? `Your Oyun account has been moved from ${escapeHtml(from)} to ${escapeHtml(next)} at your request.`
    : `Your Oyun account now uses this address. It was moved here from ${escapeHtml(from)}.`;
  const warn = wasOld
    ? "If you did not ask for this, reply to this email straight away — whoever holds the new address can reset the password on your account."
    : "If you were not expecting this, reply to this email straight away.";

  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${line}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      You will sign in with ${escapeHtml(next)} from now on. Your password has
      not changed, and nothing in your journey has moved.
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">${warn}</p>
  `);
  const text = [line, "", `You will sign in with ${next} from now on.`, "", warn].join("\n");

  return sendEmail({ to, subject: "The address on your Oyun account has changed", html, text, kind: "address-changed" });
}

/**
 * "Here is where your own copy lives."
 *
 * ── Why this mails a signpost and not a file ─────────────────────────────
 * Because an export is the family's whole diary, and the one promise the
 * admin centre makes is that it never touches a family's content. A link
 * that produced the file on its own would break that promise twice over: an
 * admin would be causing content to move, and the link itself would be a way
 * into a journey for anyone who came across the email.
 *
 * So this points at Settings. It needs signing in, the download is built for
 * whoever is signed in, and the admin who sent it is no nearer the contents
 * than they were before. What it saves the person is the hunt for the button.
 */
/**
 * "Somebody here made a reset link for your account."
 *
 * ── Why this is sent at all ──────────────────────────────────────────────
 * Because a link handed over by hand is the one thing anybody here can do
 * that reaches inside a family's account rather than merely acting on it.
 * The person it belongs to cannot stop it, but they can be told it happened
 * and ask why — and that is the whole difference between a power and a
 * secret. It names who did it, on purpose.
 *
 * It says nothing about how the link is being delivered, because that is
 * between them and whoever is helping them.
 */
export async function sendResetTakenEmail({
  to,
  name,
  by,
  minutes,
}: {
  to: string;
  name: string | null;
  by: string;
  minutes: number;
}): Promise<boolean> {
  const hello = name?.trim() ? `${escapeHtml(name.trim().split(/\s+/)[0])},` : "Hello,";
  const line = `Somebody at Oyun (${escapeHtml(by)}) made a password reset link for your account, to pass to you directly. It works for ${minutes} minutes.`;
  const warn =
    "If you did not ask anybody for help getting in, reply to this email now. Until you do, change your password as soon as you can get in.";

  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${hello}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">${line}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      Nobody here can read your diary, your letters or anything your family
      has kept. This is the one thing anybody here can do that touches your
      account itself, which is why you are being told about it.
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">${warn}</p>
  `);
  const text = [hello, "", line, "", warn].join("\n");

  return sendEmail({
    to,
    subject: "A reset link was made for your Oyun account",
    html,
    text,
    kind: "reset-taken",
  });
}

export async function sendExportLinkEmail({
  to,
  name,
  link,
}: {
  to: string;
  name: string | null;
  link: string;
}): Promise<boolean> {
  const hello = name?.trim() ? `${escapeHtml(name.trim().split(/\s+/)[0])},` : "Hello,";

  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${hello}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      You asked for a copy of everything you have kept in Oyun. It is waiting
      for you in Settings — sign in, and the download is at
      &ldquo;Take everything with you&rdquo;.
    </p>
    <p style="font-size:14px;line-height:1.7;">
      <a href="${escapeHtml(link)}" style="color:#C9A227;">Open Settings</a>
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      The file is made for whoever is signed in, so this link is no use to
      anybody else. Nobody here has read it, and nobody here can.
    </p>
  `);
  const text = [
    hello,
    "",
    "You asked for a copy of everything you have kept in Oyun. It is waiting for you in Settings — sign in, and the download is at “Take everything with you”.",
    "",
    link,
    "",
    "The file is made for whoever is signed in, so this link is no use to anybody else. Nobody here has read it, and nobody here can.",
  ].join("\n");

  return sendEmail({ to, subject: "Your own copy of everything in Oyun", html, text, kind: "export-link" });
}

/**
 * The health report, sent to a doctor at the patient's (or her partner's)
 * request.
 *
 * The link is the report: view-only, for its period only, and it stops when
 * it expires or she closes it. Attachments come only when she ticked for
 * them, and the email says plainly that those, unlike the link, stay in the
 * inbox. Replies go to whoever sent it — this is their message, not Oyun's.
 * The message she typed is escaped and kept as paragraphs.
 */
export async function sendDoctorReportEmail({
  to,
  senderName,
  senderEmail,
  patientName,
  periodText,
  link,
  expires,
  note,
  attachments,
}: {
  to: string;
  senderName: string;
  senderEmail: string;
  patientName: string;
  periodText: string;
  link: string;
  expires: string;
  note: string | null;
  attachments: { filename: string; content: string; contentType: string }[];
}): Promise<boolean> {
  const who = escapeHtml(senderName);
  const patient = escapeHtml(patientName);
  const paras = (note ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const files = attachments.map((a) => a.filename);
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">Hello,</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      ${who} has shared ${patient === who ? "her" : `${patient}&rsquo;s`} home health record with you, for ${escapeHtml(periodText)} — the readings, medicines and notes kept in the Oyun app.
    </p>
    ${paras.map((p) => `<p style="font-size:14px;line-height:1.7;color:#ECE8DE;border-left:2px solid #C9A227;padding-left:10px;">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`).join("")}
    <p style="font-size:14px;line-height:1.7;">
      <a href="${escapeHtml(link)}" style="display:inline-block;background:#C9A227;color:#1a1208;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Open the report</a>
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      View-only, no login needed. The link works until ${escapeHtml(expires)}, and ${who} can close it at any time. You can print it or save it as a PDF from there.
      ${files.length ? `<br/><br/>Attached at their request: ${files.map(escapeHtml).join(", ")}. Unlike the link, these stay in your inbox.` : ""}
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      Replying to this email goes to ${who}. Everything in the record was entered at home by the family; Oyun does not measure or verify any value. It is a home record to support your conversation, not a clinical record.
    </p>
    <p style="font-size:11px;line-height:1.6;color:#8A9099;">If the button does not work, paste this into your browser:<br/>${escapeHtml(link)}</p>
  `);
  const text = [
    "Hello,",
    "",
    `${senderName} has shared ${patientName === senderName ? "her" : `${patientName}'s`} home health record with you, for ${periodText} — the readings, medicines and notes kept in the Oyun app.`,
    ...(paras.length ? ["", ...paras] : []),
    "",
    `Open the report: ${link}`,
    "",
    `View-only, no login needed. The link works until ${expires}, and ${senderName} can close it at any time.`,
    ...(files.length ? ["", `Attached at their request: ${files.join(", ")}. Unlike the link, these stay in your inbox.`] : []),
    "",
    `Replying goes to ${senderName}. Everything in the record was entered at home by the family; Oyun does not measure or verify any value.`,
  ].join("\n");
  return sendEmail({
    to,
    subject: `Home health record for ${patientName} — ${periodText}`,
    html,
    text,
    kind: "doctor-report",
    replyTo: senderEmail,
    attachments,
  });
}

/**
 * A word from the people who keep Oyun, to everybody.
 *
 * ── Why the body is plain text and escaped ───────────────────────────────
 * Because it is typed into a box in a back office, often at the end of a
 * long day, and an operator composing HTML there is how a broken email
 * reaches three thousand people at once. Paragraphs are made from blank
 * lines and everything else is escaped, so the worst a typo can do is look
 * like a typo.
 */
/**
 * A patient inviting her doctor to see her records — lib/clinician-invite.ts.
 *
 * Written for someone who may never have heard of Oyun: who is asking, what
 * they would see, that it costs nothing and promises no monitoring, and one
 * button. A reply goes to the patient herself.
 */
export async function sendClinicianInviteEmail({
  to,
  doctorName,
  patientName,
  patientEmail,
  note,
  link,
  expires,
  withAppointments,
  withPhotos,
}: {
  to: string;
  doctorName: string | null;
  patientName: string;
  patientEmail: string | null;
  note: string | null;
  link: string;
  expires: string;
  withAppointments: boolean;
  withPhotos: boolean;
}): Promise<boolean> {
  const who = escapeHtml(patientName);
  const hello = doctorName?.trim() ? `Hello ${escapeHtml(doctorName.trim())},` : "Hello,";
  const paras = (note ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const sees = [
    "her home readings — blood pressure, glucose, weight and more — with anything out of range marked",
    "symptoms and notes, medicines and the doses taken, tests and vaccines",
    ...(withAppointments ? ["appointments and scans, with what came of them"] : []),
    ...(withPhotos ? ["photographs she attached to readings and tests"] : []),
  ];
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${hello}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      ${who} keeps her pregnancy health records in Oyun, and would like to share them with you as her doctor or midwife.
    </p>
    ${paras.map((p) => `<p style="font-size:14px;line-height:1.7;color:#ECE8DE;border-left:2px solid #C9A227;padding-left:10px;">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`).join("")}
    <p style="margin:24px 0;">
      <a href="${escapeHtml(link)}" style="display:inline-block;background:#E6A94E;color:#0B0E14;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">See ${who}&rsquo;s records</a>
    </p>
    <p style="font-size:13px;line-height:1.7;color:#ECE8DE;">You will see:</p>
    <ul style="font-size:13px;line-height:1.7;color:#ECE8DE;padding-left:18px;margin:4px 0 12px;">
      ${sees.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}
    </ul>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      The button opens a page where you create a free clinician account with this email address (or sign in, if you have one), and her records open straight away. Nothing else of hers is shared — not her diary, letters or family. She can see when you open her records and can stop sharing at any time.
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      Oyun is not a monitoring service: it does not alert you to anything, and she knows to contact her maternity unit herself for anything urgent. Everything in the record was entered at home; Oyun does not measure or verify any value.
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      This invitation is for ${escapeHtml(to)} only and is open until ${escapeHtml(expires)}. Replying to this email goes to ${who}. If you were not expecting it, you can ignore it — nothing is shared unless you accept.
    </p>
    <p style="font-size:11px;line-height:1.6;color:#8A9099;">If the button does not work, paste this into your browser:<br/>${escapeHtml(link)}</p>
  `);
  const text = [
    doctorName?.trim() ? `Hello ${doctorName.trim()},` : "Hello,",
    "",
    `${patientName} keeps her pregnancy health records in Oyun, and would like to share them with you as her doctor or midwife.`,
    ...(paras.length ? ["", ...paras] : []),
    "",
    `See her records: ${link}`,
    "",
    "You will see:",
    ...sees.map((x) => `- ${x}`),
    "",
    "The link opens a page where you create a free clinician account with this email address (or sign in, if you have one), and her records open straight away. Nothing else of hers is shared. She can see when you open her records and can stop sharing at any time.",
    "",
    "Oyun is not a monitoring service: it does not alert you to anything. Everything in the record was entered at home.",
    "",
    `This invitation is for ${to} only and is open until ${expires}. Replying to this email goes to ${patientName}. If you were not expecting it, you can ignore it.`,
  ].join("\n");
  return sendEmail({
    to,
    subject: `${patientName} would like to share her health records with you`,
    html,
    text,
    kind: "clinician-invite",
    replyTo: patientEmail ?? undefined,
  });
}

/**
 * A doula inviting a mother to work with her in Oyun — lib/doula.ts.
 *
 * For somebody who may not use Oyun yet: who is asking, what joining means
 * (lessons and classes from her doula, and she chooses what to share), that
 * nothing is shared until she says so, and one button. A reply goes to the
 * doula herself.
 */
export async function sendDoulaInviteEmail({
  to,
  motherName,
  doulaName,
  doulaLine,
  doulaEmail,
  note,
  link,
  expires,
}: {
  to: string;
  motherName: string | null;
  doulaName: string;
  doulaLine: string;
  doulaEmail: string | null;
  note: string | null;
  link: string;
  expires: string;
}): Promise<boolean> {
  const who = escapeHtml(doulaName);
  const hello = motherName?.trim() ? `Hello ${escapeHtml(motherName.trim())},` : "Hello,";
  const paras = (note ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${hello}</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      ${escapeHtml(doulaLine)} would like to support you through your pregnancy and the weeks after, using Oyun.
    </p>
    ${paras.map((p) => `<p style="font-size:14px;line-height:1.7;color:#ECE8DE;border-left:2px solid #C9A227;padding-left:10px;">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`).join("")}
    <p style="margin:24px 0;">
      <a href="${escapeHtml(link)}" style="display:inline-block;background:#E6A94E;color:#0B0E14;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">See the invitation</a>
    </p>
    <p style="font-size:13px;line-height:1.7;color:#ECE8DE;">
      In Oyun, ${who} can send you lessons, videos and classes, and you can message each other. You choose what, if anything, she may see of your own records — your birth preferences, appointments, health report — and you can change it or stop at any time.
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      Nothing is shared until you accept and choose. If you do not use Oyun yet, the button lets you create a free account with this email address first.
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      This invitation is for ${escapeHtml(to)} and is open until ${escapeHtml(expires)}. Replying to this email goes to ${who}. If you were not expecting it, you can ignore it.
    </p>
    <p style="font-size:11px;line-height:1.6;color:#8A9099;">If the button does not work, paste this into your browser:<br/>${escapeHtml(link)}</p>
  `);
  const text = [
    motherName?.trim() ? `Hello ${motherName.trim()},` : "Hello,",
    "",
    `${doulaLine} would like to support you through your pregnancy and the weeks after, using Oyun.`,
    ...(paras.length ? ["", ...paras] : []),
    "",
    `See the invitation: ${link}`,
    "",
    `In Oyun, ${doulaName} can send you lessons, videos and classes, and you can message each other. You choose what, if anything, she may see of your own records, and you can change it or stop at any time.`,
    "",
    "Nothing is shared until you accept and choose. If you do not use Oyun yet, the link lets you create a free account with this email address first.",
    "",
    `This invitation is for ${to} and is open until ${expires}. Replying to this email goes to ${doulaName}.`,
  ].join("\n");
  return sendEmail({
    to,
    subject: `${doulaName} would like to be your doula in Oyun`,
    html,
    text,
    kind: "doula-invite",
    replyTo: doulaEmail ?? undefined,
  });
}

export async function sendBroadcastEmail({
  to,
  userId,
  name,
  subject,
  body,
}: {
  to: string;
  /** Set only for an announcement to those who opted in; one sent to
   *  everyone (a service notice) carries no unsubscribe. */
  userId?: string;
  name: string | null;
  subject: string;
  body: string;
}): Promise<boolean> {
  // Always greeted: "Hi Amara," — or "Hello," for an account with no name.
  const first = name?.trim().split(/\s+/)[0] ?? "";
  const greeting = first ? `Hi ${first},` : "Hello,";
  const paragraphs = body
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="font-size:14px;line-height:1.7;color:#ECE8DE;">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`,
    )
    .join("");

  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(greeting)}</p>
    ${paragraphs}
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      You are getting this because you have an Oyun account. You can turn
      emails off in Settings.
    </p>
  `);
  const text = [greeting, "", body, "", "You are getting this because you have an Oyun account. You can turn emails off in Settings."]
    .join("\n");

  return sendEmail({ to, subject, html, text, kind: "broadcast", unsubscribe: userId ? { userId, kind: "email" } : undefined });
}


/**
 * The host's thank-you, emailed to every guest who replied and left an
 * address — with the date, the place and the useful links in it.
 *
 * ── Why it is allowed at all ─────────────────────────────────────────────
 * A guest gave their address for messages about this one day, and the reply
 * form says so. This is one of them: it is about the day, it carries what
 * they need to get there, and it goes once — the caller stamps each guest so
 * a second press reaches only people who have replied since. Like every
 * other guest email it says why it came and how to stop.
 *
 * Returns the addresses accepted by the provider.
 */
export async function sendGuestThankYouEmails({
  guests,
  title,
  when,
  where,
  hostName,
  note,
  links,
  url,
}: {
  guests: { email: string; name: string; answer: string }[];
  title: string;
  when: string;
  where?: string | null;
  hostName: string;
  note?: string | null;
  links: LinkLike[];
  url: string;
}): Promise<string[]> {
  const useful = links
    .map((l) => ({ label: linkLabel(l.kind, l.label), mark: LINK_META[toLinkKind(l.kind)].mark, href: cleanUrl(l.url) }))
    .filter((l): l is { label: string; mark: string; href: string } => l.href !== null);
  const own = note?.trim() || null;

  const items = guests.map((g) => {
    const greeting = g.name?.trim() || "Hello";
    const maybe = g.answer === "MAYBE";
    const lead = maybe
      ? "Thank you for letting us know you hope to come."
      : "Thank you for saying you'll be there.";
    const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE9DF;">${escapeHtml(greeting)},</p>
    <p style="font-size:15px;line-height:1.7;color:#ECE9DF;margin:0 0 4px;">${escapeHtml(lead)}</p>
    ${own ? `<p style="font-size:15px;line-height:1.7;color:#ECE9DF;margin:12px 0 2px;white-space:pre-wrap;">${escapeHtml(own)}</p><p style="font-size:12px;color:#8B9086;margin:0;">— ${escapeHtml(hostName)}</p>` : ""}
    <div style="height:20px;"></div>
    <p style="font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;color:#ECE9DF;margin:0 0 10px;">${escapeHtml(title)}</p>
    <p style="font-size:15px;line-height:1.7;color:#ECE9DF;margin:0;">${escapeHtml(when)}</p>
    ${where ? `<p style="font-size:14px;line-height:1.7;color:#8B9086;margin:4px 0 0;">${escapeHtml(where)}</p>` : ""}
    ${
      useful.length > 0
        ? `<p style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#8B9086;margin:22px 0 8px;">Everything you'll need</p>
    ${useful
      .map(
        (l) =>
          `<p style="margin:0 0 8px;"><a href="${escapeHtml(l.href)}" style="display:inline-block;border:1px solid #3A3F4A;border-radius:10px;padding:10px 14px;color:#ECE9DF;text-decoration:none;font-size:14px;">${l.mark}&nbsp; ${escapeHtml(l.label)}</a></p>`,
      )
      .join("")}`
        : ""
    }
    <p style="margin:24px 0;">
      <a href="${url}" style="display:inline-block;background:#CF7D43;color:#120D08;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">See the invitation</a>
    </p>
    <p style="font-size:12px;line-height:1.7;color:#8B9086;">
      You are getting this because you replied to ${escapeHtml(hostName)}'s invitation
      and left this address. Open the invitation and take your reply back to stop —
      that removes your address with it. It is used for nothing else.
    </p>
  `);
    const text = [
      `${greeting},`,
      "",
      lead,
      own ? "" : null,
      own,
      own ? `— ${hostName}` : null,
      "",
      title,
      when,
      where ?? null,
      useful.length > 0 ? "" : null,
      useful.length > 0 ? "Everything you'll need:" : null,
      ...useful.map((l) => `${l.mark} ${l.label}: ${l.href}`),
      "",
      `See the invitation: ${url}`,
      "",
      `You are getting this because you replied to ${hostName}'s invitation and left this address.`,
      "Open the invitation and take your reply back to stop — that removes your",
      "address with it. It is used for nothing else.",
    ]
      .filter((l): l is string => l !== null)
      .join("\n");
    return { to: g.email, subject: `Thank you — ${title}`, html, text };
  });

  return sendEmailBatch(items, "guest-thanks");
}


/**
 * The thank-you for coming, after the day — with a few of the photographs.
 *
 * Sent once, only to guests who said yes, left an address, and replied on a
 * form that promised "a thank-you afterwards". It says so at the foot, and
 * that it is the last message about this day.
 */
export async function sendGuestAfterEmails({
  guests,
  title,
  hostName,
  note,
  photos,
  url,
}: {
  guests: { email: string; name: string }[];
  title: string;
  hostName: string;
  note?: string | null;
  photos: string[];
  url: string;
}): Promise<string[]> {
  const own = note?.trim() || null;
  const shown = photos.filter((p) => /^https:\/\//.test(p)).slice(0, 4);
  const items = guests.map((g) => {
    const greeting = g.name?.trim() || "Hello";
    const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE9DF;">${escapeHtml(greeting)},</p>
    <p style="font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.3;color:#ECE9DF;margin:0 0 10px;">Thank you for coming to ${escapeHtml(title)}.</p>
    ${own ? `<p style="font-size:15px;line-height:1.7;color:#ECE9DF;margin:0 0 2px;white-space:pre-wrap;">${escapeHtml(own)}</p><p style="font-size:12px;color:#8B9086;margin:0;">— ${escapeHtml(hostName)}</p>` : ""}
    ${
      shown.length
        ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:20px 0 4px;border-collapse:separate;border-spacing:6px;"><tr>${shown
            .map(
              (p, i) =>
                `${i === 2 ? "</tr><tr>" : ""}<td style="width:50%;"><a href="${url}"><img src="${escapeHtml(p)}" alt="" width="240" style="display:block;width:100%;height:auto;border-radius:10px;" /></a></td>`,
            )
            .join("")}</tr></table>`
        : ""
    }
    <p style="margin:22px 0;">
      <a href="${url}" style="display:inline-block;background:#CF7D43;color:#120D08;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">${photos.length ? "See the photos" : "See the invitation"}</a>
    </p>
    <p style="font-size:12px;line-height:1.7;color:#8B9086;">
      You are getting this because you told ${escapeHtml(hostName)} you were coming
      and agreed to a thank-you afterwards. This is the last message about this
      day, and your address goes with the invitation.
    </p>
  `);
    const text = [
      `${greeting},`,
      "",
      `Thank you for coming to ${title}.`,
      own ? "" : null,
      own,
      own ? `— ${hostName}` : null,
      "",
      `${photos.length ? "See the photos" : "See the invitation"}: ${url}`,
      "",
      `You are getting this because you told ${hostName} you were coming and agreed to a`,
      "thank-you afterwards. This is the last message about this day.",
    ]
      .filter((l): l is string => l !== null)
      .join("\n");
    return { to: g.email, subject: `Thank you for coming — ${title}`, html, text };
  });
  return sendEmailBatch(items, "guest-after");
}

/**
 * "Is this your address?" — at sign-up, when an address is changed, or when
 * somebody asks for the link again from Settings.
 *
 * It proves the address belongs to the person: admin rights and invitations
 * are matched by address, so an address nobody has proved must not carry
 * them. See lib/email-confirm.ts.
 */
export async function sendConfirmEmail({
  to,
  name,
  link,
  change = false,
}: {
  to: string;
  name?: string | null;
  link: string;
  /** True when this is a new address replacing an old one. */
  change?: boolean;
}): Promise<boolean> {
  const greeting = name?.trim() || "Hello";
  const lead = change
    ? "You asked to use this address for your Oyun account. Confirm it below and it takes over from the old one."
    : "Please confirm this is your email address, so Oyun knows it is really you.";
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(greeting)},</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">${escapeHtml(lead)}</p>
    <p style="margin:24px 0;">
      <a href="${link}" style="display:inline-block;background:#E6A94E;color:#120D08;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:14px;">Confirm my email</a>
    </p>
    <p style="font-size:12px;line-height:1.7;color:#8A9099;">
      The link works for three days. If you did not ask for this, ignore it — nothing changes.
    </p>
  `);
  const text = [
    `${greeting},`,
    "",
    lead,
    "",
    `Confirm my email: ${link}`,
    "",
    "The link works for three days. If you did not ask for this, ignore it — nothing changes.",
  ].join("\n");
  return sendEmail({ to, subject: change ? "Confirm your new email address" : "Confirm your email address", html, text, kind: "confirm-email" });
}

/**
 * A word to the OLD address when somebody asks to move the account to a new
 * one — so a change nobody meant is noticed while it can still be stopped.
 */
export async function sendEmailChangeNotice({
  to,
  newEmail,
}: {
  to: string;
  newEmail: string;
}): Promise<boolean> {
  const masked = newEmail.replace(/^(.).*(@.*)$/, "$1…$2");
  const html = shell(`
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      Somebody signed in to your Oyun account asked to change its email to ${escapeHtml(masked)}.
      Nothing changes until that new address is confirmed.
    </p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">
      If this was you, there is nothing to do. If it was not, sign in and change your password now.
    </p>
  `);
  const text = [
    `Somebody signed in to your Oyun account asked to change its email to ${masked}.`,
    "Nothing changes until that new address is confirmed.",
    "",
    "If this was you, there is nothing to do. If it was not, sign in and change your password now.",
  ].join("\n");
  return sendEmail({ to, subject: "Your email address is being changed", html, text, kind: "email-change-notice" });
}

/** The six-digit sign-in code — optional; the password stays the ordinary way in. */
export async function sendSignInCodeEmail({
  to,
  name,
  code,
}: {
  to: string;
  name?: string | null;
  code: string;
}): Promise<boolean> {
  const greeting = name?.trim() || "Hello";
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(greeting)},</p>
    <p style="font-size:14px;line-height:1.7;color:#ECE8DE;">Here is your code to sign in to Oyun:</p>
    <p style="font-size:32px;letter-spacing:8px;font-weight:600;color:#ECE8DE;margin:16px 0;">${spaced}</p>
    <p style="font-size:12px;line-height:1.7;color:#8A9099;">
      It works for ten minutes. If you did not ask for it, ignore this email — nobody can sign in without the code.
    </p>
  `);
  const text = [
    `${greeting},`,
    "",
    `Here is your code to sign in to Oyun: ${spaced}`,
    "",
    "It works for ten minutes. If you did not ask for it, ignore this email.",
  ].join("\n");
  return sendEmail({ to, subject: `${spaced} is your Oyun sign-in code`, html, text, kind: "sign-in-code" });
}

/**
 * A plain note to the super-admins that something is wrong — see
 * lib/health.ts. Never carries anybody's words: a job name, an error
 * message cut short, a page address.
 */
export async function sendAdminAlert({
  to,
  subject,
  lines,
}: {
  to: string;
  subject: string;
  lines: string[];
}): Promise<boolean> {
  const link = `${SITE_URL}/admintc/health`;
  const html = shell(`
    <p style="font-size:15px;line-height:1.7;">${escapeHtml(subject)}</p>
    ${lines.map((l) => `<p style="font-size:13px;line-height:1.7;color:#8A9099;margin:6px 0;">${escapeHtml(l)}</p>`).join("")}
    <p style="margin:20px 0 0;"><a href="${link}" style="color:#8A9099;">Open the health page</a></p>
  `);
  const text = [subject, "", ...lines, "", `Health page: ${link}`].join("\n");
  return sendEmail({ to, subject: `[Oyun] ${subject}`, html, text, kind: "admin-alert" });
}

/**
 * A thank-you for a registry gift, written by the family and sent only when
 * one of them presses Send on it (app/registry/actions.ts). Goes to the
 * address the guest chose to leave on the claim form for exactly this, and
 * says so at the foot. A reply goes to whoever sent it.
 */
export async function sendRegistryThanksEmail({
  to,
  guestName,
  hostName,
  itemTitle,
  note,
  url,
  replyTo,
}: {
  to: string;
  guestName: string | null;
  hostName: string;
  itemTitle: string;
  note: string;
  url: string;
  replyTo?: string | null;
}): Promise<boolean> {
  const hello = guestName?.trim() ? `Dear ${guestName.trim()},` : "Hello,";
  const html = shell(`
    <p style="font-size:16px;line-height:1.6;color:#ECE8DE;">${escapeHtml(hello)}</p>
    <p style="font-size:15px;line-height:1.7;color:#ECE8DE;white-space:pre-wrap;">${escapeHtml(note)}</p>
    <p style="font-size:12px;color:#8A9099;margin:0;">— ${escapeHtml(hostName)}, for ${escapeHtml(itemTitle)}</p>
    <p style="margin:24px 0;">
      <a href="${escapeHtml(url)}" style="display:inline-block;border:1px solid #3A3F4A;border-radius:8px;padding:10px 16px;color:#ECE8DE;text-decoration:none;font-size:14px;">See the registry</a>
    </p>
    <p style="font-size:12px;line-height:1.6;color:#8A9099;">
      You are getting this because you left this address on ${escapeHtml(hostName)}&rsquo;s registry for a thank-you. It is used for nothing else.
    </p>
  `);
  const text = [
    hello,
    "",
    note,
    `— ${hostName}, for ${itemTitle}`,
    "",
    `See the registry: ${url}`,
    "",
    `You are getting this because you left this address on ${hostName}'s registry for a thank-you. It is used for nothing else.`,
  ].join("\n");
  return sendEmail({
    to,
    subject: `Thank you from ${hostName}`,
    html,
    text,
    kind: "registry-thanks",
    replyTo: replyTo ?? undefined,
  });
}
