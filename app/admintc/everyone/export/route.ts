import { audit, currentAdmin, unlockedFor } from "@/lib/admin";
import { DIRECTORY_EXPORT_CAP, describeDirectoryQuery, directoryAll, readDirectoryQuery } from "@/lib/admin-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The list of accounts as a CSV — the same filters as the page, every match
 * rather than a page of them. Super admins only, with the centre unlocked;
 * anybody else gets the ordinary 404, as for the rest of the centre. Each
 * export is written down with its filters and how many rows left.
 *
 * Accounts and counts only: no entry, reading, result, note or message is in
 * it, because none is in what lib/admin-db.ts can read.
 */
export async function GET(req: Request) {
  const admin = await currentAdmin();
  if (!admin || !admin.isSuper || !unlockedFor(admin.email)) return new Response("Not found", { status: 404 });

  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  const f = readDirectoryQuery(params);
  const rows = await directoryAll(f);
  await audit(admin.email, "exported the list of accounts", null, `${rows.length} rows · ${describeDirectoryQuery(f)}`);

  const iso = (d: Date | null) => (d ? d.toISOString() : "");
  const head = ["name", "email", "joined", "email_confirmed", "last_seen", "last_active", "suspended", "kinds", "journeys", "doula", "clinician", "admin", "voice", "time_zone"];
  const lines = [head.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.name ?? "",
        r.email ?? "",
        iso(r.joined),
        r.confirmed ? iso(r.confirmed) : r.confirmedAsOld ? "before confirmation began" : "",
        iso(r.lastSeen),
        iso(r.lastActive),
        iso(r.suspended),
        r.roles.map((x) => x.toLowerCase()).join(" "),
        String(r.journeys),
        r.doula ? "yes" : "no",
        r.clinician ? "yes" : "no",
        r.admin ? "yes" : "no",
        r.voice.toLowerCase(),
        r.timeZone ?? "",
      ]
        .map(cell)
        .join(","),
    );
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const capped = rows.length >= DIRECTORY_EXPORT_CAP ? `-first-${DIRECTORY_EXPORT_CAP}` : "";
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="oyun-accounts-${stamp}${capped}.csv"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Robots-Tag": "noindex",
    },
  });
}

/**
 * One CSV cell. Quoted when it must be, and a name that begins like a formula
 * (= + - @) is made inert — a spreadsheet must not run what somebody typed as
 * their name.
 */
function cell(v: string): string {
  let s = v.replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}
