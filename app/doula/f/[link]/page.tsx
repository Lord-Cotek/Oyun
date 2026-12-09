import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaAccess } from "@/lib/doula";
import { buildReport, presetPeriod } from "@/lib/health-report";
import { localDay } from "@/lib/medication";
import { motherTimeZone } from "@/lib/medication-db";
import { computePosition, gestationLabel } from "@/lib/stage";
import { appointmentTitle } from "@/lib/appointments";
import { bagFor, bagProgress, hasPreferences, preferenceSheet, readBagExtras, readPreferences } from "@/lib/birth-prep";
import { MOOD_OPTIONS } from "@/lib/mood-check";
import { ReportDocument } from "@/components/health/report/ReportDocument";
import { PreferenceSheet } from "@/components/health/birth/PreferenceSheet";
import { EndFamilyButton } from "@/components/doula/DoulaForms";
import { contractionRows, clock, spoken, summarise, FORGOTTEN_AFTER_SEC } from "@/lib/labour";
import { Thread } from "@/components/doula/Thread";
import { MessageBox } from "@/components/doula/MessageBox";
import { AutoRefresh } from "@/components/doula/AutoRefresh";
import { VisitForm } from "@/components/doula/VisitForm";

export const dynamic = "force-dynamic";
// No title from her name: a tab or a history list is not where it should sit.
export const metadata: Metadata = { title: "Family", robots: { index: false, follow: false } };

function fmt(d: Date, tz: string, time = false): string {
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: tz,
    ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/**
 * One family, as the mother chose to share it with this doula — lib/doula.ts.
 *
 * Each section is offered only when she shares it, and each query that reads
 * her records carries that condition itself, so a section she has switched
 * off is never read for the doula at all. Every opening is recorded and shown
 * to her.
 */
export default async function DoulaFamily({
  params,
  searchParams,
}: {
  params: { link: string };
  searchParams: { tab?: string };
}) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/sign-in?callbackUrl=/doula/f/${params.link}`);
  const link = await doulaAccess(session.user.id, params.link);
  if (!link) {
    return (
      <main className="mx-auto max-w-xl px-6 py-20 text-center">
        <p className="eyebrow text-muted">Family</p>
        <h1 className="mt-3 font-serif text-3xl text-ink">This family is not linked to you.</h1>
        <p className="mt-4 prose-serif-sm text-muted">The link may have ended, or it belongs to another doula. Nothing is shown.</p>
        <Link href="/doula" className="mt-6 inline-block font-mono text-xs text-accent underline underline-offset-4">
          Back to your families
        </Link>
      </main>
    );
  }

  // Recorded before anything is read, so she sees every opening.
  // A page refreshing itself (a thread, contractions) is the same visit:
  // one record per five minutes, so her list shows openings, not ticks.
  const recentView = await prisma.doulaView.findFirst({ where: { linkId: link.id, at: { gt: new Date(Date.now() - 5 * 60_000) } }, select: { id: true } });
  if (!recentView) await prisma.doulaView.create({ data: { linkId: link.id } });

  const j = link.journey;
  const name = j.owner.name?.trim() || j.owner.email || "A mother";
  const first = name.split(/\s+/)[0];
  const tz = await motherTimeZone(j.id);
  const pos = computePosition(j.dueDate);
  const stage = j.status === "LOSS" ? "Pregnancy loss recorded" : pos.born ? `Month ${pos.month} after birth` : gestationLabel(pos.week ?? 0, pos.dayInWeek ?? 0);
  const partner = link.partnerSees
    ? await prisma.membership.findFirst({ where: { journeyId: j.id, role: "PARTNER" }, select: { user: { select: { name: true } } } })
    : null;

  const [meUser, lastRead] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.user.id }, select: { timeZone: true } }),
    prisma.doulaRead.findUnique({ where: { linkId_userId: { linkId: link.id, userId: session.user.id } }, select: { readAt: true } }),
  ]);
  const myTz = meUser?.timeZone || tz;
  const unread = await prisma.doulaMessage.count({ where: { linkId: link.id, fromDoula: false, ...(lastRead ? { createdAt: { gt: lastRead.readAt } } : {}) } });

  const TABS = [
    { key: "overview", label: "Overview", on: true },
    { key: "labour", label: "Contractions", on: link.shareLabour },
    { key: "messages", label: unread ? `Messages (${unread})` : "Messages", on: true },
    { key: "birth", label: "Birth plan", on: link.shareBirthPrep },
    { key: "appointments", label: "Appointments", on: link.shareAppointments },
    { key: "health", label: "Health report", on: link.shareHealth },
    { key: "mood", label: "Mood checks", on: true },
    { key: "lessons", label: "Lessons", on: true },
    { key: "visits", label: "Visit notes", on: true },
  ].filter((t) => t.on);
  const tab = TABS.some((t) => t.key === searchParams.tab) ? searchParams.tab! : "overview";

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 print:max-w-none print:p-0">
      <div className="print:hidden">
        <Link href="/doula" className="font-mono text-xs text-muted hover:text-ink">
          ← Your families
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-serif text-3xl leading-snug text-ink">
              {name}
              {partner?.user.name ? <span className="text-muted"> &amp; {partner.user.name.split(/\s+/)[0]}</span> : null}
            </h1>
            <p className="mt-1 font-mono text-xs text-muted">
              {stage}
              {!pos.born && j.status !== "LOSS" ? ` · due ${fmt(j.dueDate, tz)}` : ""}
              {j.babyCount > 1 ? ` · ${j.babyCount === 2 ? "twins" : `${j.babyCount} babies`}` : ""}
            </p>
          </div>
          <EndFamilyButton linkId={link.id} name={first} />
        </div>
        <nav aria-label="Sections" className="mt-5 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`/doula/f/${link.id}?tab=${t.key}`}
              aria-current={tab === t.key ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-full px-4 font-mono text-xs transition-colors ${
                tab === t.key ? "bg-accent text-on-accent" : "border border-border text-ink hover:border-accent"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="mt-6">
        {tab === "overview" && <Overview link={link} first={first} tz={tz} partner={partner?.user.name ?? null} />}
        {tab === "birth" && link.shareBirthPrep && <BirthPlan journeyId={j.id} name={name} babyCount={j.babyCount} />}
        {tab === "appointments" && link.shareAppointments && <Appointments journeyId={j.id} tz={tz} />}
        {tab === "health" && link.shareHealth && <Health journeyId={j.id} dueDate={j.dueDate} tz={tz} />}
        {tab === "mood" && <Mood journeyId={j.id} first={first} />}
        {tab === "lessons" && <Lessons linkId={link.id} first={first} tz={tz} />}
        {tab === "labour" && link.shareLabour && <Labour linkId={link.id} journeyId={j.id} first={first} tz={myTz} />}
        {tab === "messages" && <Messages linkId={link.id} me={session.user.id} tz={myTz} />}
        {tab === "visits" && <Visits linkId={link.id} first={first} tz={myTz} />}
      </div>
    </main>
  );
}

function Overview({
  link,
  first,
  tz,
  partner,
}: {
  link: { createdAt: Date; partnerSees: boolean; shareBirthPrep: boolean; shareAppointments: boolean; shareHealth: boolean; shareLabour: boolean };
  first: string;
  tz: string;
  partner: string | null;
}) {
  const rows: [string, boolean][] = [
    ["Birth preferences and hospital bag", link.shareBirthPrep],
    ["Appointments and scans", link.shareAppointments],
    ["Health report", link.shareHealth],
    ["Contractions, on the day", link.shareLabour],
    [partner ? `${partner.split(/\s+/)[0]} joins in` : "Her partner joins in", link.partnerSees],
  ];
  return (
    <section className="max-w-2xl rounded-2xl border border-border bg-surface p-5">
      <p className="font-serif text-xl text-ink">What {first} shares with you</p>
      <ul className="mt-3 space-y-1.5">
        {rows.map(([label, on]) => (
          <li key={label} className="flex items-baseline gap-2.5 prose-serif-sm">
            <span aria-hidden className={`font-mono text-xs ${on ? "text-accent" : "text-muted"}`}>
              {on ? "✓" : "–"}
            </span>
            <span className={on ? "text-ink" : "text-muted"}>{label}</span>
          </li>
        ))}
        <li className="flex items-baseline gap-2.5 prose-serif-sm">
          <span aria-hidden className="font-mono text-xs text-muted">·</span>
          <span className="text-muted">Mood checks, only a result she chooses to show you</span>
        </li>
      </ul>
      <p className="mt-4 prose-serif-xs text-muted">
        Since {fmt(link.createdAt, tz)}. She chooses all of this and can change it at any time; she can see each time you open
        this page. Oyun does not monitor her for you.
      </p>
    </section>
  );
}

async function BirthPlan({ journeyId, name, babyCount }: { journeyId: string; name: string; babyCount: number }) {
  const [prep, mother] = await Promise.all([
    prisma.birthPrep.findUnique({ where: { journeyId }, select: { preferences: true, preferencesAt: true, bagDone: true, bagExtras: true } }),
    prisma.journey.findUnique({ where: { id: journeyId }, select: { owner: { select: { voice: true } } } }),
  ]);
  const prefs = readPreferences(prep?.preferences);
  // The bag as SHE sees it, in her own voice: it is her list.
  const sections = bagFor(mother?.owner.voice, babyCount);
  const extras = readBagExtras(prep?.bagExtras);
  const done = prep?.bagDone ?? [];
  const { packed, total } = bagProgress(sections, done, extras);
  const missing = sections.flatMap((s) => s.items.filter((i) => !done.includes(i.key)).map((i) => i.label));
  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
      <div>
        {hasPreferences(prefs) ? (
          <PreferenceSheet
            name={name}
            lines={preferenceSheet(prefs)}
            updated={prep?.preferencesAt ? prep.preferencesAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : null}
          />
        ) : (
          <p className="prose-serif-sm text-muted">She hasn&rsquo;t written her birth preferences yet.</p>
        )}
      </div>
      <section className="rounded-2xl border border-border bg-surface p-5">
        <p className="font-serif text-xl text-ink">Hospital bag</p>
        <p className="mt-1 font-mono text-xs text-muted" data-testid="doula-bag">
          {packed} of {total} packed
        </p>
        {missing.length > 0 && (
          <>
            <p className="eyebrow mb-1 mt-4 text-muted">Not packed yet</p>
            <ul className="space-y-1">
              {missing.slice(0, 14).map((m) => (
                <li key={m} className="prose-serif-xs text-ink">
                  {m}
                </li>
              ))}
              {missing.length > 14 && <li className="prose-serif-xs text-muted">and {missing.length - 14} more</li>}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

async function Appointments({ journeyId, tz }: { journeyId: string; tz: string }) {
  const rows = await prisma.appointment.findMany({
    where: { journeyId, cancelledAt: null },
    orderBy: { at: "desc" },
    take: 60,
    select: { id: true, kind: true, title: true, at: true, hasTime: true, where: true, who: true, outcome: true },
  });
  const now = new Date();
  const upcoming = rows.filter((r) => r.at >= now).reverse();
  const past = rows.filter((r) => r.at < now);
  const Row = ({ r }: { r: (typeof rows)[number] }) => (
    <li className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-serif text-lg text-ink">{appointmentTitle(r.kind, r.title)}</p>
        <p className="font-mono text-xs text-muted">{fmt(r.at, tz, r.hasTime)}</p>
      </div>
      {(r.where || r.who) && <p className="mt-1 font-mono text-xs text-muted">{[r.who, r.where].filter(Boolean).join(" · ")}</p>}
      {r.outcome?.trim() && <p className="mt-2 whitespace-pre-wrap prose-serif-xs text-ink">{r.outcome}</p>}
    </li>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section>
        <h2 className="mb-3 font-serif text-xl text-ink">Coming up</h2>
        {upcoming.length ? <ul className="space-y-3">{upcoming.map((r) => <Row key={r.id} r={r} />)}</ul> : <p className="prose-serif-xs text-muted">Nothing in her book.</p>}
      </section>
      <section>
        <h2 className="mb-3 font-serif text-xl text-ink">Before</h2>
        {past.length ? <ul className="space-y-3">{past.map((r) => <Row key={r.id} r={r} />)}</ul> : <p className="prose-serif-xs text-muted">Nothing yet.</p>}
      </section>
    </div>
  );
}

async function Health({ journeyId, dueDate, tz }: { journeyId: string; dueDate: Date; tz: string }) {
  const today = localDay(new Date(), tz);
  const since = new Date(dueDate.getTime() - 280 * 86_400_000).toISOString().slice(0, 10);
  const period = presetPeriod("4w", today, since);
  // No photographs for a doula: the report's figures and notes only.
  const report = await buildReport(journeyId, period, { photos: false });
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <ReportDocument r={report} fileBase="" />
    </div>
  );
}

/** Results she chose to show her doula, one by one. The condition is in the query. */
async function Mood({ journeyId, first }: { journeyId: string; first: string }) {
  const rows = await prisma.moodCheck.findMany({
    where: { journeyId, forDoulaAt: { not: null } },
    orderBy: { takenAt: "desc" },
    take: 24,
    select: { id: true, low: true, worry: true, selfHarm: true, takenAt: true },
  });
  if (!rows.length) {
    return (
      <p className="max-w-prose prose-serif-sm text-muted">
        {first} hasn&rsquo;t shown you a mood check. Each result stays with her unless she chooses to show it.
      </p>
    );
  }
  return (
    <div className="max-w-2xl">
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className={`rounded-xl border p-4 ${r.selfHarm > 0 ? "border-negative/60 bg-negative/[0.05]" : "border-border bg-surface"}`}>
            <p className="font-mono text-[0.68rem] uppercase tracking-widest text-muted">
              {r.takenAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
            </p>
            <p className="mt-1 font-serif text-lg text-ink">
              Low mood {r.low} of 27 · Worry {r.worry} of 6
            </p>
            <p className={`mt-1 prose-serif-sm ${r.selfHarm > 0 ? "text-negative" : "text-muted"}`}>
              Thoughts of self-harm: {MOOD_OPTIONS[r.selfHarm] ?? "Not at all"}
              {r.selfHarm > 0 ? ". Please make sure she has told her midwife or doctor today." : ""}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-3 prose-serif-xs text-muted">Self-reported at home. A screening questionnaire, not a diagnosis.</p>
    </div>
  );
}

/** What she has sent this family, and how far they have got with it. */
async function Lessons({ linkId, first, tz }: { linkId: string; first: string; tz: string }) {
  const sends = await prisma.doulaSend.findMany({
    where: { linkId },
    orderBy: { sentAt: "desc" },
    take: 200,
    select: { sentAt: true, lesson: { select: { id: true, title: true, kind: true, checklist: true, dones: { where: { linkId }, select: { doneAt: true, checks: true } } } } },
  });
  if (!sends.length) {
    return (
      <p className="max-w-prose prose-serif-sm text-muted">
        You haven&rsquo;t sent {first} anything yet. Open a lesson in{" "}
        <Link href="/doula/library" className="text-accent underline underline-offset-4">
          your library
        </Link>{" "}
        to send it.
      </p>
    );
  }
  return (
    <ul className="max-w-2xl space-y-2">
      {sends.map(({ sentAt, lesson: l }) => {
        const d = l.dones[0];
        const ticks = l.kind === "CHECKLIST" ? `${d?.checks.length ?? 0} of ${l.checklist.length} ticked` : null;
        return (
          <li key={l.id}>
            <Link href={`/doula/library/${l.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border border-border bg-surface px-4 py-3 hover:border-accent">
              <span className="min-w-0">
                <span className="block font-serif text-lg leading-snug text-ink">{l.title}</span>
                <span className="block font-mono text-[0.62rem] uppercase tracking-widest text-muted">Sent {fmt(sentAt, tz)}</span>
              </span>
              <span className={`font-mono text-xs ${d?.doneAt ? "text-accent" : "text-muted"}`}>
                {[ticks, d?.doneAt ? "✓ Done" : "Not done yet"].filter(Boolean).join(" · ")}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Her contractions as she times them, read-only, refreshed every half
 * minute. Only when she shares them: the query itself carries that
 * condition, so a link without it reads nothing even if the tab is typed.
 */
async function Labour({ linkId, journeyId, first, tz }: { linkId: string; journeyId: string; first: string; tz: string }) {
  const since = new Date(Date.now() - 24 * 3_600_000);
  const list = await prisma.contraction.findMany({
    where: { journeyId, startedAt: { gte: since }, journey: { doulaLinks: { some: { id: linkId, shareLabour: true, endedAt: null } } } },
    orderBy: { startedAt: "asc" },
    take: 300,
    select: { id: true, startedAt: true, endedAt: true },
  });
  const rows = contractionRows(list);
  const now = Date.now();
  const s = summarise(rows, now);
  const running = rows.find((r) => r.end === null && (now - r.start) / 1000 < FORGOTTEN_AFTER_SEC);
  const time = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  return (
    <div className="max-w-2xl">
      <AutoRefresh seconds={30} />
      {rows.length === 0 ? (
        <p className="prose-serif-sm text-muted">{first} hasn&rsquo;t timed any contractions in the last day. You&rsquo;ll be told when she starts.</p>
      ) : (
        <>
          <div className="rounded-2xl border border-border bg-surface p-5">
            {running && <p className="mb-2 font-mono text-xs uppercase tracking-widest text-accent">One is happening now · since {time(running.start)}</p>}
            <p className="font-serif text-xl text-ink" data-testid="labour-summary">
              {s ? spoken(s) : `${rows.length} timed so far — not enough yet to say how far apart.`}
            </p>
            <p className="mt-2 prose-serif-xs text-muted">As {first} times them in Oyun. Refreshes by itself every half minute.</p>
          </div>
          <table className="mt-4 w-full text-left">
            <thead>
              <tr className="font-mono text-[0.62rem] uppercase tracking-widest text-muted">
                <th className="py-2 font-normal">Started</th>
                <th className="py-2 font-normal">Lasted</th>
                <th className="py-2 font-normal">Apart</th>
              </tr>
            </thead>
            <tbody className="font-mono text-sm text-ink" style={{ fontVariantNumeric: "tabular-nums" }}>
              {[...rows].reverse().slice(0, 40).map((r) => (
                <tr key={r.id} className="border-t border-border/60">
                  <td className="py-2">{time(r.start)}</td>
                  <td className="py-2">{r.lengthSec != null ? clock(r.lengthSec) : "…"}</td>
                  <td className="py-2">{r.gapSec != null ? clock(r.gapSec) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="mt-4 prose-serif-xs text-muted">Timings are what she records. Her midwife or maternity unit decides when she should come in.</p>
    </div>
  );
}

/** The thread with this family. Opening it marks it read. */
async function Messages({ linkId, me, tz }: { linkId: string; me: string; tz: string }) {
  const [messages, people] = await Promise.all([
    prisma.doulaMessage.findMany({ where: { linkId }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, fromId: true, fromDoula: true, body: true, createdAt: true } }),
    prisma.doulaLink.findUnique({
      where: { id: linkId },
      select: { journey: { select: { memberships: { where: { role: { in: ["MOTHER", "PARTNER"] } }, select: { user: { select: { id: true, name: true } } } } } } },
    }),
  ]);
  await prisma.doulaRead.upsert({ where: { linkId_userId: { linkId, userId: me } }, create: { linkId, userId: me }, update: { readAt: new Date() } });
  const names = Object.fromEntries((people?.journey.memberships ?? []).map((m) => [m.user.id, m.user.name?.trim().split(/\s+/)[0] || "Family"]));
  return (
    <div className="max-w-2xl space-y-5">
      <AutoRefresh seconds={20} />
      <Thread messages={messages.reverse()} me={me} names={names} tz={tz} />
      <MessageBox linkId={linkId} side="doula" />
    </div>
  );
}

/** Her notes of visits — hers, unless she shares one. */
async function Visits({ linkId, first, tz }: { linkId: string; first: string; tz: string }) {
  const visits = await prisma.doulaVisit.findMany({ where: { linkId }, orderBy: { day: "desc" }, take: 100, select: { id: true, day: true, body: true, sharedAt: true } });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
      <section className="rounded-2xl border border-border bg-surface p-5">
        <h2 className="mb-3 font-serif text-xl text-ink">A new note</h2>
        <VisitForm linkId={linkId} today={today} />
      </section>
      <section>
        <h2 className="mb-3 font-serif text-xl text-ink">Notes</h2>
        {visits.length === 0 ? (
          <p className="prose-serif-sm text-muted">No notes yet. They stay yours unless you share one with {first}&rsquo;s family.</p>
        ) : (
          <ul className="space-y-3" data-testid="visits">
            {visits.map((v) => (
              <li key={v.id} className="rounded-xl border border-border bg-surface p-4">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-mono text-xs text-ink">
                      {v.day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
                    </span>
                    <span className={`ml-2 font-mono text-[0.6rem] uppercase tracking-widest ${v.sharedAt ? "text-accent" : "text-muted"}`}>
                      {v.sharedAt ? "Shared with the family" : "Only you"}
                    </span>
                    <span className="mt-1 block whitespace-pre-line prose-serif-sm text-ink/90">{v.body}</span>
                  </summary>
                  <div className="mt-4 border-t border-border pt-4">
                    <VisitForm linkId={linkId} id={v.id} day={ymd(v.day)} body={v.body} shared={!!v.sharedAt} today={today} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
