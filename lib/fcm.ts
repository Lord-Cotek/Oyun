import { prisma } from "@/lib/prisma";

/**
 * Native push via Firebase Cloud Messaging — delivers to the installed
 * Capacitor apps (FCM on Android, APNs-via-Firebase on iOS). It stays a no-op
 * until FIREBASE_SERVICE_ACCOUNT is set, so nothing breaks before it's wired.
 *
 * FIREBASE_SERVICE_ACCOUNT is the full service-account JSON (as a string) from
 * the Firebase console → Project settings → Service accounts → Generate key.
 */
type AdminApp = import("firebase-admin/app").App;

let appPromise: Promise<AdminApp | null> | null = null;

function loadApp(): Promise<AdminApp | null> {
  if (appPromise) return appPromise;
  appPromise = (async () => {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) return null;
    try {
      const { initializeApp, getApps, cert } = await import("firebase-admin/app");
      if (getApps().length) return getApps()[0];
      return initializeApp({ credential: cert(JSON.parse(raw)) });
    } catch {
      return null;
    }
  })();
  return appPromise;
}

export function fcmEnabled(): boolean {
  return !!process.env.FIREBASE_SERVICE_ACCOUNT;
}

export interface NativePayload {
  title: string;
  body?: string;
  href?: string;
  /** The bell row this push stands for, so a tap can mark it read. */
  nid?: string;
}

/** What happened to one device, for the "send me a test" check in Settings. */
export interface NativeResult {
  platform: string;
  ok: boolean;
  /** FCM's error code when it failed (never the token itself). */
  error?: string;
}

/** Codes that mean the token itself is gone, and only those. "invalid-argument"
 *  is not one: it is also what a malformed message gets, and pruning on it
 *  would wipe every device somebody has because of one bad send. */
function isDeadToken(code: string): boolean {
  return (
    code.includes("registration-token-not-registered") ||
    code.includes("invalid-registration-token")
  );
}

/** Send a native push to all of a user's registered devices. Best-effort:
 *  never throws; failures are logged (code only) so they can be seen. */
export async function sendNativeToUser(
  userId: string,
  payload: NativePayload,
): Promise<NativeResult[]> {
  try {
    const app = await loadApp();
    if (!app) return [];

    const tokens = await prisma.nativePushToken.findMany({
      where: { userId },
      select: { id: true, token: true, platform: true },
    });
    if (tokens.length === 0) return [];

    // The number on the app's icon: what is still unread in the bell, this
    // one included (notify() writes the row before it pushes).
    const unread = await prisma.notification
      .count({ where: { userId, readAt: null } })
      .catch(() => null);

    const data: Record<string, string> = {};
    if (payload.href) data.href = payload.href;
    if (payload.nid) data.nid = payload.nid;

    const { getMessaging } = await import("firebase-admin/messaging");
    const res = await getMessaging(app).sendEachForMulticast({
      tokens: tokens.map((t) => t.token),
      notification: { title: payload.title, body: payload.body ?? "" },
      data,
      android: {
        priority: "high",
        notification: { channelId: "default", sound: "default" },
      },
      apns: {
        payload: {
          aps: { sound: "default", ...(unread !== null ? { badge: Math.min(unread, 99) } : {}) },
        },
      },
    });

    const results: NativeResult[] = [];
    const dead: string[] = [];
    res.responses.forEach((r, i) => {
      const platform = tokens[i].platform;
      if (r.success) {
        results.push({ platform, ok: true });
        return;
      }
      const code = r.error?.code ?? "unknown";
      results.push({ platform, ok: false, error: code });
      if (isDeadToken(code)) dead.push(tokens[i].id);
      else console.warn(`[fcm] send failed (${platform}): ${code}`);
    });
    // Prune tokens the platform reports as gone.
    if (dead.length) {
      await prisma.nativePushToken
        .deleteMany({ where: { id: { in: dead } } })
        .catch(() => {});
    }
    return results;
  } catch (err) {
    // Native push must never break the action that triggered it.
    console.warn("[fcm] send error", (err as { code?: string })?.code ?? (err as Error)?.message);
    return [];
  }
}

/**
 * Set the number on the iPhone app's icon without showing anything: sent when
 * the bell is read, so the icon doesn't keep counting what has been seen.
 * Android's launcher dots follow the notification shade by themselves.
 */
export async function setNativeBadge(userId: string, count: number): Promise<void> {
  try {
    const app = await loadApp();
    if (!app) return;
    const tokens = await prisma.nativePushToken.findMany({
      where: { userId, platform: "ios" },
      select: { token: true },
    });
    if (tokens.length === 0) return;
    const { getMessaging } = await import("firebase-admin/messaging");
    await getMessaging(app).sendEachForMulticast({
      tokens: tokens.map((t) => t.token),
      apns: {
        headers: { "apns-push-type": "alert", "apns-priority": "5" },
        payload: { aps: { badge: Math.max(0, Math.min(count, 99)) } },
      },
    });
  } catch {
    // Best-effort.
  }
}
