import { createHash } from "node:crypto";

/**
 * Reset links are stored as a hash, not as themselves.
 *
 * A reset link IS the account for the hour it lives (see lib/admin-db.ts), so
 * a copy of the table — a backup, a leaked read — should not be a set of
 * keys. The link in the email carries the token; the row carries its SHA-256.
 *
 * ── Why the lookup also tries the raw token ──────────────────────────────
 * Links already sitting in inboxes when this shipped were stored raw, and
 * the admin desk still writes raw ones. Matching either keeps every live link
 * working; raw rows age out within the hour they were made for.
 */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The values a stored row's `token` may hold for this link. */
export function resetTokenKeys(token: string): string[] {
  return [hashResetToken(token), token];
}
