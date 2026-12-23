"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Bridges native push into the web app when it's running inside the Capacitor
 * shell. It talks to the FirebaseMessaging plugin through the injected
 * `window.Capacitor` bridge (no bundling needed, since the plugin is registered
 * natively), registers the device token with the server, and routes a tapped
 * notification to its deep link. On a normal browser this is a no-op.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cap = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, any>;
};

type Shown = { title: string; body?: string; href?: string; nid?: string };

/** Tell the server this notification was opened, so the bell and the number
 *  on the iPhone icon stop counting it. */
function markRead(nid: unknown) {
  if (typeof nid !== "string" || !nid) return;
  fetch("/api/notifications/read", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: nid }),
  })
    .then(() => window.dispatchEvent(new Event("app:notification")))
    .catch(() => {});
}

export function NativePush() {
  // Android shows nothing for a push that lands while the app is open (iOS
  // does, through presentationOptions), so show it here instead.
  const [shown, setShown] = useState<Shown | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const cap: Cap | undefined = (window as any).Capacitor;
    if (!cap?.isNativePlatform?.()) return;
    const FM = cap.Plugins?.FirebaseMessaging;
    if (!FM) return;

    const platform = cap.getPlatform?.() ?? "unknown";
    let cancelled = false;

    async function sendToken(token: string) {
      if (!token) return;
      await fetch("/api/push/native/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, platform }),
      }).catch(() => {});
    }

    async function register() {
      try {
        const perm = await FM.requestPermissions();
        if (perm?.receive && perm.receive !== "granted") return;
        // The server sends Android notifications on the "default" channel
        // (lib/fcm.ts). Android 8+ only rings for a channel that exists, so
        // make it before the first notification arrives. iOS has no channels.
        if (platform === "android") {
          await FM.createChannel?.({
            id: "default",
            name: "Notifications",
            importance: 4,
            visibility: 1,
          }).catch?.(() => {});
        }
        const { token } = await FM.getToken();
        if (!cancelled && token) await sendToken(token);
      } catch {
        /* best-effort */
      }
    }

    register();

    const listeners: Array<{ remove: () => void }> = [];
    // Token can rotate — keep the server current.
    FM.addListener?.("tokenReceived", (e: any) => {
      if (e?.token) sendToken(e.token);
    })?.then?.((l: any) => listeners.push(l));
    // Tapping the notification marks it read and opens its deep link (same
    // anchors as the bell).
    FM.addListener?.("notificationActionPerformed", (e: any) => {
      const data = e?.notification?.data ?? {};
      markRead(data.nid);
      const href = data.href;
      if (typeof href === "string" && href.startsWith("/")) {
        window.location.assign(href);
      }
    })?.then?.((l: any) => listeners.push(l));
    // A push that arrives while the app is open: refresh the bell, and on
    // Android (where the system shows nothing) put it on screen for a moment.
    FM.addListener?.("notificationReceived", (e: any) => {
      window.dispatchEvent(new Event("app:notification"));
      if (platform !== "android") return;
      const n = e?.notification ?? {};
      const data = n.data ?? {};
      if (!n.title) return;
      setShown({ title: n.title, body: n.body, href: data.href, nid: data.nid });
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setShown(null), 7000);
    })?.then?.((l: any) => listeners.push(l));

    return () => {
      cancelled = true;
      listeners.forEach((l) => l.remove?.());
    };
  }, []);

  if (!shown) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 z-[60] mx-auto max-w-md rounded-xl border border-border bg-surface p-3 shadow-lg"
      style={{ top: "calc(env(safe-area-inset-top, 0px) + 0.75rem)" }}
    >
      <button
        type="button"
        className="tap block w-full text-left"
        onClick={() => {
          const s = shown;
          setShown(null);
          markRead(s.nid);
          if (s.href && s.href.startsWith("/")) window.location.assign(s.href);
        }}
      >
        <span className="block text-sm font-medium text-ink">{shown.title}</span>
        {shown.body ? (
          <span className="mt-0.5 block text-sm text-muted">{shown.body}</span>
        ) : null}
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        className="tap absolute right-1 top-1 px-2 text-muted"
        onClick={() => setShown(null)}
      >
        ×
      </button>
    </div>
  );
}
