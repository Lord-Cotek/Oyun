import webpush from "web-push";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { prisma } from "@/lib/prisma";

const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const SUBJECT = process.env.VAPID_SUBJECT ?? "mailto:hello@oyun.cotek.app";

let configured = false;
function ensureConfigured(): boolean {
  if (configured) return true;
  if (!PUBLIC_KEY || !PRIVATE_KEY) return false;
  try {
    webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
    configured = true;
    return true;
  } catch {
    return false;
  }
}

export function pushEnabled(): boolean {
  return !!PUBLIC_KEY && !!PRIVATE_KEY;
}

export interface PushPayload {
  title: string;
  body?: string;
  href?: string;
  /** The bell row this push stands for. */
  nid?: string;
}

/** Send a push to all of a user's devices. Prunes dead subscriptions. Best-effort. */
export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<{ ok: boolean; error?: string }[]> {
  if (!ensureConfigured()) return [];
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  if (subs.length === 0) return [];

  return Promise.all(
    subs.map(async (s) => {
      try {
        // Never to an address that is not a push service, even one stored
        // before the subscribe route checked — see lib/push-endpoint.ts.
        if (!isPushEndpoint(s.endpoint)) {
          await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
          return { ok: false, error: "not-a-push-service" };
        }
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
        );
        return { ok: true };
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
          return { ok: false, error: "gone" };
        }
        console.warn(`[push] web push failed: ${status ?? "error"}`);
        return { ok: false, error: String(status ?? "error") };
      }
    }),
  );
}
