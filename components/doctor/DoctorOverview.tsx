import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { asMother, buildReport, presetPeriod } from "@/lib/health-report";
import { readingsBetween } from "@/lib/health-log-view";
import { loadDoctorTests } from "@/lib/doctor-tests";
import { appointmentTitle } from "@/lib/appointments";
import { localDay } from "@/lib/medication";
import { TrendCharts, hasTrends } from "@/components/health/report/ReportDocument";

/**
 * One screen a doctor can read before an appointment: what changed since
 * they last looked, what is out of range, the newest tests, the trends, her
 * medicines and her next visit. Each part links to its full tab.
 *
 * ── What it may show ─────────────────────────────────────────────────────
 * Nothing the tabs do not already show under the same switches: reports only
 * while she shares photographs and PDFs, appointments only while she shares
 * them, posts only those she chose. It reads; it changes nothing she keeps.
 *
 * ── "Since you last looked" ──────────────────────────────────────────────
 * Every page a doctor opens is recorded for her (ClinicianView), so moving
 * between tabs makes several in a minute. A visit is a run of openings with
 * no gap longer than half an hour; "last looked" is the end of the visit
 * before this one.
 */

const SITTING = 30 * 60_000;
const DAY = 86_400_000;

export async function lastVisitBefore(linkId: string, now: Date): Promise<Date | null> {
  const views = await prisma.clinicianView.findMany({ where: { linkId }, orderBy: { at: "desc" }, take: 500, select: { at: true } });
  let edge = now.getTime();
  for (const v of views) {
    const t = v.at.getTime();
    if (edge - t <= SITTING) {
      edge = t;
      continue;
    }
    return v.at;
  }
  return null;
}

const LEVEL_WORD: Record<string, string> = { high: "High", low: "Low", urgent: "Act now" };
const MARK: Record<string, string> = { high: "▲", low: "▼", urgent: "‼" };

export async function DoctorOverview({
  linkId,
  journeyId,
  tz,
  photos,
  appointments,
  stage,
  due,
}: {
  linkId: string;
  journeyId: string;
  tz: string;
  photos: boolean;
  appointments: boolean;
  stage: string;
  due: string;
}) {
  const now = new Date();
  const tab = (t: string, extra = "") => `/doctor/p/${linkId}?tab=${t}${extra}`;
  const fmtDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: tz });
  const fmtWhen = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz });
  const utcDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  const last = await lastVisitBefore(linkId, now);
  const fortnight = new Date(now.getTime() - 14 * DAY);
  const readFrom = last && last < fortnight ? last : fortnight;
  const today = localDay(now, tz);

  const [a, tests, report] = await Promise.all([
    asMother(journeyId),
    loadDoctorTests(journeyId, { reports: photos, appointments, tz }),
    buildReport(journeyId, presetPeriod("4w", today), { photos: false, testFiles: false }),
  ]);
  const readings = await readingsBetween(a, readFrom, new Date(now.getTime() + 60_000)); // newest first

  /* ── Since you last looked ── */
  type Change = { text: string; href: string; strong?: boolean };
  const changes: Change[] = [];
  if (last) {
    const fresh = readings.filter((r) => new Date(r.takenAt) > last);
    const out = fresh.filter((r) => r.level === "high" || r.level === "low" || r.level === "urgent").length;
    if (fresh.length) {
      changes.push({
        text: `${fresh.length} reading${fresh.length === 1 ? "" : "s"} logged${out ? ` — ${out} out of range` : ""}`,
        href: tab("report"),
        strong: out > 0,
      });
    }
    const updated = tests.filter((t) => t.updatedAt > last);
    if (updated.length) {
      const names = updated.slice(0, 3).map((t) => t.title).join(", ");
      changes.push({ text: `Test${updated.length === 1 ? "" : "s"} added or updated: ${names}${updated.length > 3 ? ` and ${updated.length - 3} more` : ""}`, href: tab("tests") });
    }
    const newReports = tests.reduce((n, t) => n + t.reports.filter((f) => f.createdAt > last).length, 0);
    if (newReports) changes.push({ text: `${newReports} new test report${newReports === 1 ? "" : "s"}`, href: tab("tests") });
    const [replies, posts, appts, plans] = await Promise.all([
      prisma.clinicianNote.count({ where: { linkId, byClinician: false, removedAt: null, createdAt: { gt: last } } }),
      prisma.post.count({ where: { journeyId, forDoctorAt: { gt: last } } }),
      appointments ? prisma.appointment.count({ where: { journeyId, cancelledAt: null, createdAt: { gt: last } } }) : Promise.resolve(0),
      prisma.medicationPlan.count({ where: { journeyId, createdAt: { gt: last } } }),
    ]);
    if (replies) changes.push({ text: `${replies} repl${replies === 1 ? "y" : "ies"} to your notes`, href: tab("notes"), strong: true });
    if (plans) changes.push({ text: `${plans} medicine${plans === 1 ? "" : "s"} added`, href: tab("report") });
    if (appts) changes.push({ text: `${appts} appointment${appts === 1 ? "" : "s"} added`, href: tab("appointments") });
    if (posts) changes.push({ text: `${posts} post${posts === 1 ? "" : "s"} shared with you`, href: tab("posts") });
  }

  /* ── Needs attention: the last fourteen days ── */
  const flagged = readings
    .filter((r) => new Date(r.takenAt) >= fortnight && (r.level === "high" || r.level === "low" || r.level === "urgent"))
    .slice(0, 8);
  const flaggedTotal = readings.filter((r) => new Date(r.takenAt) >= fortnight && (r.level === "high" || r.level === "low" || r.level === "urgent")).length;

  /* ── Medicines she is on, with the last four weeks' doses ── */
  const meds = report.medicines.filter((m) => !m.stopped);

  /* ── Her next visit ── */
  const next = appointments
    ? await prisma.appointment.findFirst({
        where: { journeyId, cancelledAt: null, at: { gte: new Date(now.getTime() - DAY / 2) } },
        orderBy: { at: "asc" },
        select: { kind: true, title: true, at: true, hasTime: true, where: true },
      })
    : null;

  const h = report.header;
  const card = "rounded-xl border border-border bg-surface p-5";
  const head = "eyebrow mb-3 text-muted";
  const more = "mt-3 inline-block font-mono text-xs text-accent underline underline-offset-2";

  return (
    <div className="space-y-4" data-testid="doctor-overview">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-border bg-surface p-5 sm:grid-cols-4">
        <Fact k="Stage" v={stage} />
        <Fact k="Due" v={due} />
        <Fact k="Blood group" v={h.bloodGroup || "Not recorded"} />
        <Fact k="Allergies" v={h.allergies || "None recorded"} />
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card} aria-labelledby="ov-since" data-testid="ov-since">
          <h2 id="ov-since" className={head}>
            {last ? `Since you last looked · ${fmtWhen(last)}` : "Your first look"}
          </h2>
          {!last ? (
            <p className="prose-serif-sm text-muted">This is the first time you have opened her records. Everything here is new to you.</p>
          ) : changes.length === 0 ? (
            <p className="prose-serif-sm text-muted">Nothing new since then.</p>
          ) : (
            <ul className="space-y-2">
              {changes.map((c, i) => (
                <li key={i}>
                  <Link href={c.href} className={`prose-serif-sm underline-offset-2 hover:underline ${c.strong ? "text-negative" : "text-ink"}`}>
                    {c.text}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={card} aria-labelledby="ov-flag" data-testid="ov-attention">
          <h2 id="ov-flag" className={head}>Out of range · last 14 days</h2>
          {flagged.length === 0 ? (
            <p className="prose-serif-sm text-muted">No readings out of range in the last 14 days.</p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {flagged.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 font-mono text-xs">
                    <span className="text-muted">{fmtWhen(new Date(r.takenAt))}</span>
                    <span className="text-ink">
                      {r.kindLabel} {r.main}
                      {r.slot ? <span className="text-muted"> · {r.slotLabel}</span> : null}
                    </span>
                    <span className={r.level === "urgent" ? "font-semibold text-negative" : "text-negative"}>
                      {MARK[r.level]} {LEVEL_WORD[r.level]}
                    </span>
                  </li>
                ))}
              </ul>
              {flaggedTotal > flagged.length && <p className="mt-2 font-mono text-xs text-muted">and {flaggedTotal - flagged.length} more</p>}
            </>
          )}
          <Link href={tab("report", "&p=2w")} className={more}>Daily log, last 2 weeks →</Link>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card} aria-labelledby="ov-tests" data-testid="ov-tests">
          <h2 id="ov-tests" className={head}>Latest tests</h2>
          {tests.length === 0 ? (
            <p className="prose-serif-sm text-muted">No tests recorded yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {tests.slice(0, 3).map((t) => (
                <li key={t.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p className="font-serif text-base text-ink">{t.title}</p>
                    <p className="font-mono text-[0.7rem] text-muted">{t.doneOn ? utcDay(t.doneOn) : "No date given"}</p>
                  </div>
                  {t.value && <p className="mt-0.5 break-words font-mono text-xs text-ink">{t.value}</p>}
                  {t.result && <p className="mt-0.5 line-clamp-2 break-words prose-serif-xs text-ink">{t.result}</p>}
                  {t.reports.length > 0 && (
                    <p className="mt-0.5 font-mono text-[0.7rem] text-muted">
                      {t.reports.length} report{t.reports.length === 1 ? "" : "s"} attached
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link href={tab("tests")} className={more}>All tests &amp; reports{tests.length > 3 ? ` (${tests.length})` : ""} →</Link>
        </section>

        <div className="space-y-4">
          {appointments && (
            <section className={card} aria-labelledby="ov-next" data-testid="ov-next">
              <h2 id="ov-next" className={head}>Next appointment</h2>
              {next ? (
                <>
                  <p className="font-serif text-base text-ink">{appointmentTitle(next.kind, next.title)}</p>
                  <p className="mt-0.5 font-mono text-xs text-muted">
                    {next.hasTime ? fmtWhen(next.at) : fmtDay(next.at)}
                    {next.where ? ` · ${next.where}` : ""}
                  </p>
                </>
              ) : (
                <p className="prose-serif-sm text-muted">None booked in Oyun.</p>
              )}
            </section>
          )}
          <section className={card} aria-labelledby="ov-meds" data-testid="ov-meds">
            <h2 id="ov-meds" className={head}>Medicines · doses in the last 4 weeks</h2>
            {meds.length === 0 ? (
              <p className="prose-serif-sm text-muted">No medicines recorded.</p>
            ) : (
              <ul className="space-y-2">
                {meds.map((m, i) => (
                  <li key={i}>
                    <p className="prose-serif-sm text-ink">
                      {m.name}
                      {m.dose ? <span className="text-muted"> · {m.dose}</span> : null}
                    </p>
                    <p className="font-mono text-[0.7rem] text-muted">
                      {m.asNeeded
                        ? `As needed · taken ${m.tally.taken} time${m.tally.taken === 1 ? "" : "s"}`
                        : `${m.schedule} · taken ${m.tally.taken} of ${m.tally.due}${m.tally.missing ? ` · ${m.tally.missing} not recorded` : ""}${m.tally.skipped ? ` · ${m.tally.skipped} skipped` : ""}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {report.stats.length > 0 && (
        <section className={card} aria-labelledby="ov-trends" data-testid="ov-trends">
          <h2 id="ov-trends" className={head}>Readings · last 4 weeks</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left font-mono text-xs tabular-nums">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-3 font-normal">Reading</th>
                  <th className="py-1 pr-3 font-normal">Count</th>
                  <th className="py-1 pr-3 font-normal">Average</th>
                  <th className="py-1 pr-3 font-normal">Flagged</th>
                  <th className="py-1 font-normal">Target</th>
                </tr>
              </thead>
              <tbody className="text-ink">
                {report.stats.map((s) => (
                  <tr key={s.label} className="border-t border-border">
                    <td className="py-1.5 pr-3">{s.label}</td>
                    <td className="py-1.5 pr-3">{s.count}</td>
                    <td className="py-1.5 pr-3">{s.avg ?? (s.min && s.max ? (s.min === s.max ? s.max : `${s.min} → ${s.max}`) : s.max ?? "—")}</td>
                    <td className={`py-1.5 pr-3 ${s.out ? "text-negative" : ""}`}>{s.out}</td>
                    <td className="py-1.5 text-muted">{s.target}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasTrends(report) && (
            <div className="mt-4 rounded-lg bg-white p-3 text-[13px] text-black">
              <TrendCharts r={report} />
            </div>
          )}
          <Link href={tab("report", "&p=4w")} className={more}>Full daily log →</Link>
        </section>
      )}

      <p className="prose-serif-xs text-muted">
        A summary of what she records at home. Oyun does not monitor her or alert you — she is told on her own screen to
        call her maternity unit about anything urgent.
      </p>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow text-muted">{k}</dt>
      <dd className="mt-0.5 break-words prose-serif-sm text-ink">{v}</dd>
    </div>
  );
}
