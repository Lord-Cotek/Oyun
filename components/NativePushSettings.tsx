"use client";

import { useEffect, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Notifications inside the App Store / Play Store app.
 *
 * The installed app gets its notifications through Firebase
 * (components/NativePush.tsx registers this phone when the app opens). This
 * row says where that stands for this phone, lets somebody switch it on when
 * they said "not now" to the first question, tells them how to undo a "Don't
 * allow" (only the phone's own settings can), and sends a test to their own
 * devices so they can see it arrive.
 */
type Perm = "granted" | "denied" | "prompt" | "unknown";

export function NativePushSettings({ appName }: { appName: string }) {
  const [perm, setPerm] = useState<Perm>("unknown");
  const [platform, setPlatform] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function plugin(): any {
    return (window as any).Capacitor?.Plugins?.FirebaseMessaging;
  }

  useEffect(() => {
    const cap = (window as any).Capacitor;
    setPlatform(cap?.getPlatform?.() ?? "");
    const FM = plugin();
    if (!FM?.checkPermissions) {
      setPerm("unknown");
      return;
    }
    FM.checkPermissions()
      .then((p: any) => {
        const r = String(p?.receive ?? "unknown");
        setPerm(r === "granted" ? "granted" : r === "denied" ? "denied" : r.startsWith("prompt") ? "prompt" : "unknown");
      })
      .catch(() => setPerm("unknown"));
  }, []);

  async function register(): Promise<boolean> {
    const FM = plugin();
    if (!FM) return false;
    const p = await FM.requestPermissions();
    if (p?.receive !== "granted") {
      setPerm(p?.receive === "denied" ? "denied" : "prompt");
      return false;
    }
    setPerm("granted");
    if (platform === "android") {
      await FM.createChannel?.({ id: "default", name: "Notifications", importance: 4, visibility: 1 }).catch?.(() => {});
    }
    const { token } = (await FM.getToken()) ?? {};
    if (!token) return false;
    const res = await fetch("/api/push/native/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, platform }),
    });
    return res.ok;
  }

  async function turnOn() {
    setBusy(true);
    setMsg(null);
    try {
      const ok = await register();
      setMsg(ok ? "Notifications are on for this phone." : "This phone didn't allow notifications.");
    } catch {
      setMsg("Couldn't turn them on. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMsg(null);
    try {
      // Make sure this phone is on the list before testing it.
      await register().catch(() => false);
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg(data.error ?? "Couldn't send a test just now.");
        return;
      }
      const sent = [...(data.native ?? []), ...(data.web ?? [])];
      const good = sent.filter((r: any) => r.ok).length;
      if (!data.nativeReady) setMsg("Notifications aren't set up on our side yet. We're on it.");
      else if (sent.length === 0) setMsg("This phone isn't registered yet. Close the app, open it again, and try once more.");
      else if (good === 0) setMsg("The test didn't go through. Close the app, open it again, and try once more.");
      else setMsg(`Test sent to ${good} ${good === 1 ? "device" : "devices"}. It should arrive in a few seconds.`);
    } catch {
      setMsg("Couldn't send a test just now.");
    } finally {
      setBusy(false);
    }
  }

  const where =
    platform === "ios"
      ? `Settings › ${appName} › Notifications`
      : `Settings › Apps › ${appName} › Notifications`;

  return (
    <div className="rounded-lg border border-border bg-bg p-4">
      <p className="font-mono text-sm text-ink">Notifications on this phone</p>
      <p className="prose-serif-xs mb-3 text-muted">
        {perm === "granted"
          ? `On. ${appName} will tell you when something needs you, even when the app is closed. The switches above choose which kinds.`
          : perm === "denied"
            ? `Turned off for ${appName} in your phone's settings. To turn them on, open ${where}, then come back and send a test.`
            : `Let ${appName} tell you when something needs you, even when the app is closed.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {perm !== "granted" && perm !== "denied" ? (
          <button
            type="button"
            onClick={turnOn}
            disabled={busy}
            className="tap rounded-lg bg-accent px-3.5 py-2 font-mono text-xs font-medium text-on-accent transition-colors hover:bg-accent-deep disabled:opacity-50"
          >
            {busy ? "Turning on…" : "Turn on notifications"}
          </button>
        ) : null}
        {perm === "granted" || perm === "denied" ? (
          <button
            type="button"
            onClick={test}
            disabled={busy}
            className="tap rounded-lg border border-border px-3.5 py-2 font-mono text-xs text-ink transition-colors hover:border-accent disabled:opacity-50"
          >
            {busy ? "Sending…" : "Send me a test"}
          </button>
        ) : null}
        {msg && <span className="font-mono text-xs text-muted">{msg}</span>}
      </div>
    </div>
  );
}
