import { prisma } from "@/lib/prisma";
import { sendNotificationEmail } from "@/lib/email";
import { sendPushToUser } from "@/lib/push";
import { sendNativeToUser } from "@/lib/fcm";
import { shouldInterrupt, CATEGORY_FIELDS } from "@/lib/notify-prefs";

export type NotificationType =
  | "prayer"
  | "reached_out"
  | "encouragement"
  | "invite_accepted"
  | "checkin"
  | "post"
  | "comment"
  | "reaction"
  | "letter_reply"
  | "registry"
  | "appointment"
  | "appointment_reminder"
  | "nudge"
  | "morning"
  | "membership"
  | "dose_reminder"
  | "health_check"
  | "health_shared"
  | "doula"
  // Added with the full upgrade (Dec 2026)
  | "support_thanks"
  | "prayer_update"
  | "prayer_answered"
  | "labour"
  | "urgent_reading"
  | "remembrance"
  | "jab_due"
  | "month_day"
  | "wellbeing"
  | "test_window"
  | "milestone_memory"
  | "letter"
  | "registry_thanks"
  // Added Dec 22 2026: the baby has arrived (was sent as invite_accepted).
  | "birth";

interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string;
  href?: string;
  /** Also send an email if the user has transactional email enabled. */
  email?: boolean;
  /**
   * The same notification in plain words, for a recipient who chose Oyun
   * without religious content — see lib/voice.ts. Needed only where `title`
   * or `body` speak of prayer, God or worship; without it, everyone gets
   * `title` and `body` as given.
   */
  plain?: { title: string; body?: string };
  /**
   * The journey this is about. Somebody in two circles (a grandmother with
   * two daughters expecting) would otherwise land in whichever journey is
   * open when they tap it; with this the link opens the right one first.
   */
  journeyId?: string;
}

/** Wrap a link so it opens its own journey first (app/journey/open). */
export function inJourney(href: string | undefined, journeyId: string | undefined): string | undefined {
  if (!href || !journeyId || href.startsWith("/journey/open")) return href;
  return `/journey/open?j=${encodeURIComponent(journeyId)}&to=${encodeURIComponent(href)}`;
}

/**
 * Create an in-app notification and — when this is a kind of thing they have
 * asked to be told about — push it to their devices and email them.
 * Best-effort: never throws into the caller.
 *
 * The record is always written, whatever the preferences say, and is written
 * before any preference is read. A switch in settings governs what taps
 * somebody on the shoulder, not what is kept: a notification somebody might
 * come looking for is not ours to throw away on the strength of a preference.
 * See lib/notify-prefs.ts.
 */
export async function notify(given: NotifyInput): Promise<void> {
  if (given.journeyId) given = { ...given, href: inJourney(given.href, given.journeyId) };
  // Each recipient hears it in their own voice. Read first, because the
  // record itself is what the bell shows; a failed read keeps the words as
  // given, which is how every notification read before the choice existed.
  let input = given;
  if (given.plain) {
    const who = await prisma.user
      .findUnique({ where: { id: given.userId }, select: { voice: true } })
      .catch(() => null);
    if (who?.voice === "GENERAL") {
      input = { ...given, title: given.plain.title, body: given.plain.body ?? given.body };
    }
  }
  let nid: string | undefined;
  try {
    const row = await prisma.notification.create({
      select: { id: true },
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        href: input.href,
      },
    });
    nid = row.id;
  } catch {
    // The record failing must never break the action that triggered it.
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: input.userId },
      select: {
        email: true,
        name: true,
        notifyByEmail: true,
        suspendedAt: true,
        ...Object.fromEntries(CATEGORY_FIELDS.map((f) => [f, true])),
      },
    });

    // Could not read them, or this group is switched off: in the first case
    // tell them anyway, in the second stay quiet.
    if (!shouldInterrupt(input.type, user as never)) return;
    // A suspended account keeps its bell, but its phone is not to be woken.
    if (user?.suspendedAt) return;

    // Push to the user's devices (best-effort). Web push (VAPID, in the
    // browser/PWA) and native push (FCM/APNs, in the installed apps) each
    // no-op until their keys are set.
    const pushPayload = {
      title: input.title,
      body: input.body,
      href: input.href,
      nid,
    };
    await Promise.all([
      sendPushToUser(input.userId, pushPayload).catch(() => {}),
      sendNativeToUser(input.userId, pushPayload).catch(() => {}),
    ]);

    if (input.email && user?.email && user.notifyByEmail) {
      await sendNotificationEmail({
        to: user.email,
        userId: input.userId,
        name: user.name,
        title: input.title,
        body: input.body ?? "",
        href: input.href,
      }).catch(() => {});
    }
  } catch {
    // Notifications must never break the action that triggered them.
  }
}
