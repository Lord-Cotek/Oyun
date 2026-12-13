import Link from "next/link";
import { audit, requireSuperAdmin } from "@/lib/admin";
import {
  DIRECTORY_KINDS,
  DIRECTORY_PAGE,
  DIRECTORY_SORT,
  DIRECTORY_STATUS,
  describeDirectoryQuery,
  directory,
  directoryCounts,
  readDirectoryQuery,
  seenSince,
  type DirectoryQuery,
  type DirectoryRow,
} from "@/lib/admin-db";

/**
 * Everyone with an account — who, since when, in what role and in what
 * state. Super admins only.
 *
 * ── What it is, and what it is not ───────────────────────────────────────
 * The list "Find a person" deliberately is not: a search over every account.
 * So it is held tighter than any other page here — super admins alone, and
 * every opening, every search and every export is written down under "What
 * was done", with the filters used. What it shows is the account and counts;
 * never a word anybody wrote, a reading, a result or a note. The data comes
 * through lib/admin-db.ts, which scripts/verify-admin-reach.mjs holds to that.
 */

const DAY = 86_400_000;
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
function ago(d: Date | null): string {
  if (!d) return "—";
  const days = Math.floor((Date.now() - d.getTime()) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30)} mo ago`;
  return `${(days / 365).toFixed(1)} yr ago`;
}

const ROLE: Record<string, string> = { MOTHER: "Mother", PARTNER: "Partner", ACCOUNTABILITY: "Circle", FAMILY: "Circle", FRIEND: "Circle" };

function state(r: DirectoryRow): { word: string; cls: string } {
  if (r.suspended) return { word: "Suspended", cls: "border-red-400/50 text-red-300" };
  if (!r.confirmed && !r.confirmedAsOld) return { word: "Unconfirmed", cls: "border-amber-400/40 text-amber-300" };
  // Nothing to go on yet, and they only just arrived: new, not dormant.
  if (!r.lastActive && Date.now() - r.joined.getTime() <= 30 * DAY) return { word: "New", cls: "border-sky-400/40 text-sky-300" };
  const since = r.lastActive ? Date.now() - r.lastActive.getTime() : Infinity;
  if (since <= 7 * DAY) return { word: "Active", cls: "border-emerald-400/40 text-emerald-300" };
  if (since <= 30 * DAY) return { word: "Quiet", cls: "border-white/20 text-white/70" };
  return { word: "Dormant", cls: "border-white/10 text-white/40" };
}

function qs(f: DirectoryQuery, over: Partial<Record<keyof DirectoryQuery, string | number | null>>): string {
  const merged: Record<string, string | number | null> = { q: f.q, kind: f.kind, status: f.status, sort: f.sort, dir: f.dir, page: f.page, ...over };
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    if (v === null || v === "" || (k === "page" && v === 1) || (k === "sort" && v === "joined") || (k === "dir" && v === "desc")) continue;
    p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

const label = "font-mono text-[0.6875rem] uppercase tracking-widest text-white/40";
const control =
  "w-full rounded border border-white/15 bg-[#141416] px-3 py-2 font-mono text-xs text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none";

export default async function EveryonePage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const admin = await requireSuperAdmin();
  const f = readDirectoryQuery(searchParams);
  await audit(admin.email, "opened the list of accounts", null, describeDirectoryQuery(f));
  const [{ rows, total }, counts, since] = await Promise.all([directory(f), directoryCounts(), seenSince()]);
  const pages = Math.max(1, Math.ceil(total / DIRECTORY_PAGE));
  const first = total ? (f.page - 1) * DIRECTORY_PAGE + 1 : 0;
  const last = Math.min(total, f.page * DIRECTORY_PAGE);

  const chips: [string, number, DirectoryQuery["status"]][] = [
    ["Everyone", counts.all, null],
    ["Active 7 days", counts.active7, "active7"],
    ["Active 30 days", counts.active30, "active30"],
    ["Nothing for 30 days", counts.dormant, "dormant"],
    ["Unconfirmed", counts.unconfirmed, "unconfirmed"],
    ["Suspended", counts.suspended, "suspended"],
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded border border-white/10 bg-white/10 sm:grid-cols-3 lg:grid-cols-6">
        {chips.map(([word, n, status]) => {
          const on = f.status === status;
          return (
            <Link
              key={word}
              href={`/admintc/everyone${qs(f, { status, page: 1 })}`}
              aria-current={on ? "true" : undefined}
              className={`block px-4 py-3 ${on ? "bg-white/[0.08]" : "bg-[#141416] hover:bg-white/[0.04]"}`}
            >
              <span className={label}>{word}</span>
              <span className="mt-1 block font-mono text-xl tabular-nums text-white">{n.toLocaleString("en-GB")}</span>
            </Link>
          );
        })}
      </div>

      <form className="grid grid-cols-1 gap-3 rounded border border-white/10 bg-[#141416] p-4 sm:grid-cols-2 lg:grid-cols-6" method="get">
        <label className="block sm:col-span-2">
          <span className={label}>Name or email</span>
          <input id="ev-q" name="q" defaultValue={f.q} placeholder="part of a name or address" className={`${control} mt-1`} />
        </label>
        <label className="block">
          <span className={label}>Kind</span>
          <select id="ev-kind" name="kind" defaultValue={f.kind ?? ""} className={`${control} mt-1`}>
            <option value="">Any</option>
            {Object.entries(DIRECTORY_KINDS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={label}>State</span>
          <select id="ev-status" name="status" defaultValue={f.status ?? ""} className={`${control} mt-1`}>
            <option value="">Any</option>
            {Object.entries(DIRECTORY_STATUS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={label}>Sort by</span>
          <select id="ev-sort" name="sort" defaultValue={f.sort} className={`${control} mt-1`}>
            {Object.entries(DIRECTORY_SORT).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={label}>Order</span>
          <select id="ev-dir" name="dir" defaultValue={f.dir} className={`${control} mt-1`}>
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-6">
          <button type="submit" className="rounded border border-white/20 px-4 py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-white/80 hover:border-white/50 hover:text-white">
            Show
          </button>
          <Link href="/admintc/everyone" className="font-mono text-[0.6875rem] uppercase tracking-widest text-white/40 underline underline-offset-4 hover:text-white">
            Clear
          </Link>
          <a
            href={`/admintc/everyone/export${qs(f, { page: null })}`}
            className="ml-auto rounded border border-amber-400/40 px-4 py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-amber-300 hover:border-amber-400"
            data-testid="export-csv"
          >
            Export these {total.toLocaleString("en-GB")} as CSV
          </a>
        </div>
      </form>

      <p className="font-mono text-[0.6875rem] leading-relaxed text-white/40">
        {since ? `“Last seen” has been kept since ${day(since)}. ` : "“Last seen” starts with each person’s next visit. "}
        Before that, “last active” falls back on the day of their last entry, reply or reading. Accounts made before 15 Nov 2026 count as confirmed, as they always have. Opening this list, each search and
        each export are written down under “What was done”.
      </p>

      <div className="overflow-x-auto rounded border border-white/10">
        <table className="w-full min-w-[56rem] text-left font-mono text-xs" data-testid="everyone-table">
          <thead className="bg-[#141416]">
            <tr className={label}>
              <th className="px-3 py-2 font-normal">Person</th>
              <th className="px-3 py-2 font-normal">Kinds</th>
              <th className="px-3 py-2 font-normal">Journeys</th>
              <th className="px-3 py-2 font-normal">Joined</th>
              <th className="px-3 py-2 font-normal">Last active</th>
              <th className="px-3 py-2 font-normal">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {rows.map((r) => {
              const s = state(r);
              const kinds = [...new Set(r.roles.map((x) => ROLE[x] ?? x)), ...(r.doula ? ["Doula"] : []), ...(r.clinician ? ["Clinician"] : []), ...(r.admin ? ["Admin"] : [])];
              return (
                <tr key={r.id} className="align-top hover:bg-white/[0.03]" data-testid="everyone-row">
                  <td className="px-3 py-2.5">
                    <p className="text-white">{r.name?.trim() || "—"}</p>
                    {r.email ? (
                      <Link href={`/admintc/people?q=${encodeURIComponent(r.email)}`} className="text-white/50 underline-offset-2 hover:text-white hover:underline">
                        {r.email}
                      </Link>
                    ) : (
                      <span className="text-white/30">no email</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {kinds.length ? (
                        kinds.map((k) => (
                          <span key={k} className={`rounded border px-1.5 py-0.5 text-[0.6875rem] ${k === "Admin" ? "border-amber-400/40 text-amber-300" : "border-white/15 text-white/70"}`}>
                            {k}
                          </span>
                        ))
                      ) : (
                        <span className="text-white/30">none yet</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-white/70">{r.journeys}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-white/70">{day(r.joined)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-white/70" title={r.lastSeen ? `Last seen ${day(r.lastSeen)}` : "Not seen since tracking began"}>
                    {ago(r.lastActive)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded border px-1.5 py-0.5 text-[0.6875rem] ${s.cls}`}>{s.word}</span>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-white/40">
                  Nobody matches.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <nav className="flex flex-wrap items-center justify-between gap-3 font-mono text-xs text-white/50" aria-label="Pages">
        <span>
          {first.toLocaleString("en-GB")}–{last.toLocaleString("en-GB")} of {total.toLocaleString("en-GB")}
        </span>
        <span className="flex gap-2">
          {f.page > 1 && (
            <Link href={`/admintc/everyone${qs(f, { page: f.page - 1 })}`} className="rounded border border-white/15 px-3 py-1.5 hover:border-white/40 hover:text-white">
              ← Previous
            </Link>
          )}
          {f.page < pages && (
            <Link href={`/admintc/everyone${qs(f, { page: f.page + 1 })}`} className="rounded border border-white/15 px-3 py-1.5 hover:border-white/40 hover:text-white">
              Next →
            </Link>
          )}
        </span>
      </nav>
    </div>
  );
}
