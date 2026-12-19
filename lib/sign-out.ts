"use client";

import { signOut } from "next-auth/react";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Sign out, and stop this device getting that person's notices first.
 *
 * ── Why ──────────────────────────────────────────────────────────────────
 * A phone keeps its push token, and a browser its push subscription, after
 * the session ends. Without this, a mother who signs out of a shared tablet
 * (or hands her phone to her sister, who signs in as herself) keeps lighting
 * it up with her own prayer requests and check-ins until the token rotates.
 *
 * Everything here is best-effort and capped at a couple of seconds: nothing
 * about tidying up a token is ever allowed to stop somebody signing out.
 */
export async function signOutHere(callbackUrl = "/") {
  await Promise.race([
    forgetThisDevice(),
    new Promise((r) => setTimeout(r, 2000)),
  ]).catch(() => {});
  await signOut({ callbackUrl });
}

async function forgetThisDevice() {
  await Promise.allSettled([forgetNativeToken(), forgetWebPush()]);
}

/** Native shell: ask the plugin for this device's token and drop it. */
async function forgetNativeToken() {
  const cap = (window as any).Capacitor;
  if (!cap?.isNativePlatform?.()) return;
  const FM = cap.Plugins?.FirebaseMessaging;
  if (!FM?.getToken) return;
  const { token } = (await FM.getToken()) ?? {};
  if (!token) return;
  // The route only deletes a token that belongs to the signed-in user, so
  // this must run before the session cookie goes.
  await fetch("/api/push/native/register", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
}

/** Browser / PWA: tell the server, then end the subscription itself. */
async function forgetWebPush() {
  if (!("serviceWorker" in navigator) || !navigator.serviceWorker.controller) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager?.getSubscription();
  if (!sub) return;
  await fetch("/api/push/unsubscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => {});
  await sub.unsubscribe();
}
