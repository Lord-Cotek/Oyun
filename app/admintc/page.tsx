import Link from "next/link";
import { currentAdmin } from "@/lib/admin";
import {
  deliveryHealth,
  featureUse,
  funnel,
  growth,
  journeyStages,
  needsAttention,
  overview,
  places,
} from "@/lib/admin-db";
import { Bars, H2, WeekChart, share } from "./OverviewCharts";

const fmt = (n: number) => n.toLocaleString("en-GB");

/**
 * The shape of things. Numbers only — nothing here can name a person, so
 * every admin sees it. The links into the list of accounts are for super
 * admins, who are the only ones that list opens for.
 */
export default async function AdminOverviewPage() {
  const [admin, o, mail, weeks, steps, use, stages, where, att] = await Promise.all([
    currentAdmin(),
    overview(),
    deliveryHealth(),
    growth(),
    funnel(),
    featureUse(),
    journeyStages(),
    places(),
    needsAttention(),
  ]);
  const isSuper = !!admin?.isSuper;
  const thisWeek = weeks[weeks.length - 1];

  const attention: { label: string; n: number; href: string | null; tone: "warn" | "bad" }[] = [
    { label: "Concerns not yet answered", n: att.concerns, href: "/admintc/concerns", tone: "bad" },
    { label: "Things that broke in the last day", n: att.errorsDay, href: "/admintc/health", tone: "bad" },
    { label: "Scheduled jobs that failed in the last day", n: att.jobsFailedDay, href: "/admintc/health", tone: "bad" },
    { label: "Emails refused in the last day", n: att.mailFailedDay, href: "/admintc/emails", tone: "warn" },
    {
      label: "Accounts unconfirmed for over a week",
      n: att.unconfirmedWeek,
      href: isSuper ? "/admintc/everyone?status=unconfirmed" : null,
      tone: "warn",
    },
    {
      label: "Accounts suspended",
      n: att.suspended,
      href: isSuper ? "/admintc/everyone?status=suspended" : null,
      tone: "warn",
    },
  ];
  const waiting = attention.filter((a) => a.n > 0);

  const tiles: [string, number, string][] = [
    ["Accounts", o.users, `${fmt(o.newUsers7)} new this week · ${fmt(o.newUsers30)} in 30 days`],
    ["Active this week", thisWeek?.active ?? 0, "different people who did something"],
    ["Journeys", o.journeys, `${fmt(o.activeJourneys7)} with an entry in the last 7 days`],
    ["Diary entries", o.posts, `${fmt(o.memberships)} memberships · ${fmt(o.registries)} registries`],
  ];

  const first = steps[0]?.people ?? 0;
  const funnelRows = steps.map((s, i) => ({
    label: s.label,
    value: s.people,
    aside:
      i === 0
        ? "everyone"
        : `${share(s.people, first)} of everyone · ${share(s.people, steps[i - 1].people)} of the step before`,
  }));

  const liveJourneys = stages.reduce((n, s) => n + s.journeys, 0);
  const J = use.journeys;
  const journeyUse = [
    { label: "Logged a reading in the last 30 days", value: use.healthLog30, aside: `${share(use.healthLog30, J)} of journeys` },
    { label: "Taking a medicine with reminders", value: use.medicines, aside: `${share(use.medicines, J)} of journeys` },
    {
      label: "Recorded a test or result",
      value: use.tests,
      aside: `${share(use.tests, J)} of journeys · ${fmt(use.testFiles)} reports attached in all`,
    },
    { label: "Logged a feed, nappy or sleep in the last 30 days", value: use.babyLog30, aside: `${share(use.babyLog30, J)} of journeys` },
    {
      label: "Sharing with a doctor",
      value: use.doctorJourneys,
      aside: `${share(use.doctorJourneys, J)} of journeys · ${fmt(use.doctorLinks)} open links · ${fmt(use.clinicians)} doctor accounts`,
    },
    {
      label: "Walking with a doula",
      value: use.doulaJourneys,
      aside: `${share(use.doulaJourneys, J)} of journeys · ${fmt(use.doulas)} doula accounts`,
    },
  ];
  const A = use.accounts;
  const mailTotal = use.mailSent7 + use.mailFailed7;

  return (
    <div className="space-y-10">
      <section aria-labelledby="att-h">
        <h2 id="att-h" className={H2}>
          Needs attention
        </h2>
        {waiting.length === 0 ? (
          <p
            className="mt-3 rounded border border-emerald-400/20 bg-emerald-400/5 px-4 py-3 text-sm text-emerald-200/90"
            data-testid="attention-clear"
          >
            <span aria-hidden="true">✓ </span>Nothing waiting. No open concerns, nothing broke and no email was refused in
            the last day.
          </p>
        ) : (
          <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="attention">
            {waiting.map((a) => {
              const inner = (
                <>
                  <span
                    className={`font-mono text-[0.6875rem] uppercase tracking-widest ${
                      a.tone === "bad" ? "text-rose-300" : "text-amber-300"
                    }`}
                  >
                    {a.tone === "bad" ? "▲ Act on" : "● Look at"}
                  </span>
                  <span className="mt-1 flex items-baseline justify-between gap-3">
                    <span className="text-sm text-white/85">{a.label}</span>
                    <span className="font-mono text-xl tabular-nums text-white">{fmt(a.n)}</span>
                  </span>
                </>
              );
              const box = `block rounded border px-4 py-3 ${
                a.tone === "bad" ? "border-rose-400/30 bg-rose-400/5" : "border-amber-400/25 bg-amber-400/5"
              }`;
              return (
                <li key={a.label} data-testid="attention-item">
                  {a.href ? (
                    <Link href={a.href} className={`${box} hover:border-white/40`}>
                      {inner}
                    </Link>
                  ) : (
                    <div className={box}>{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Totals">
        <dl className="grid grid-cols-1 gap-px overflow-hidden rounded border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map(([label, n, sub]) => (
            <div key={label} className="bg-[#141416] px-4 py-3" data-testid="tile">
              <dt className="font-mono text-[0.6875rem] uppercase tracking-widest text-white/40">{label}</dt>
              <dd className="mt-1 font-mono text-2xl tabular-nums text-white">{fmt(n)}</dd>
              <dd className="mt-0.5 font-mono text-[0.6875rem] text-white/40">{sub}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="growth-h" className="space-y-3">
        <h2 id="growth-h" className={H2}>
          The last twelve weeks
        </h2>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <WeekChart
            title="New accounts each week"
            noun="new accounts"
            testId="chart-joined"
            weeks={weeks.map((w) => ({ start: w.start, value: w.joined }))}
          />
          <WeekChart
            title="Active people each week"
            noun="active people"
            testId="chart-active"
            weeks={weeks.map((w) => ({ start: w.start, value: w.active }))}
          />
        </div>
        <p className="max-w-prose text-xs leading-relaxed text-white/40">
          Weeks start on Monday (UTC). Active means they wrote, replied, reacted or logged something that week, or
          visited it for the last time so far. Someone who only read in an earlier week leaves no trace, so earlier weeks
          read a little low.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
        <section aria-labelledby="funnel-h" className="space-y-3">
          <h2 id="funnel-h" className={H2}>
            How far people get
          </h2>
          <Bars rows={funnelRows} scale={first} testId="funnel" />
          <p className="text-xs leading-relaxed text-white/40">
            Each step counts only people who made the one before. Someone else means a partner, family or friend, a
            doula or a doctor, or an invitation still out.
          </p>
        </section>

        <section aria-labelledby="stage-h" className="space-y-3">
          <h2 id="stage-h" className={H2}>
            Where journeys are
          </h2>
          <Bars
            rows={stages.map((s) => ({ label: s.label, value: s.journeys, aside: share(s.journeys, liveJourneys) }))}
            testId="stages"
          />
          <p className="text-xs leading-relaxed text-white/40">
            Read from each due date: the second trimester from week 13, the third from week 28.
          </p>
        </section>
      </div>

      <section aria-labelledby="use-h" className="space-y-3">
        <h2 id="use-h" className={H2}>
          What people use
        </h2>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Bars rows={journeyUse} scale={J} testId="use-journeys" />
          <Bars
            scale={A}
            testId="use-accounts"
            rows={[
              { label: "Notifications switched on", value: use.push, aside: `${share(use.push, A)} of accounts, on any device` },
              { label: "Turned email off", value: use.emailOff, aside: `${share(use.emailOff, A)} of accounts` },
              {
                label: "Emails sent in the last 7 days",
                value: use.mailSent7,
                aside: `${fmt(mail.sent)} in the last day`,
              },
              {
                label: "Emails refused in the last 7 days",
                value: use.mailFailed7,
                aside: `${share(use.mailFailed7, mailTotal)} of what was sent`,
                href: "/admintc/emails",
              },
            ]}
          />
        </div>
      </section>

      <section aria-labelledby="where-h" className="space-y-3">
        <h2 id="where-h" className={H2}>
          Where people are
        </h2>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="space-y-2">
            <h3 className="text-xs text-white/50">By part of the world</h3>
            <Bars
              testId="regions"
              rows={[
                ...where.regions.map((r) => ({ label: r.region, value: r.people, aside: share(r.people, A) })),
                ...(where.unset ? [{ label: "Not known yet", value: where.unset, aside: share(where.unset, A) }] : []),
              ]}
            />
          </div>
          <div className="space-y-2">
            <h3 className="text-xs text-white/50">Biggest time zones</h3>
            <Bars
              testId="zones"
              rows={where.zones.map((z) => ({ label: z.zone.replace(/_/g, " "), value: z.people, aside: share(z.people, A) }))}
            />
          </div>
          <div className="space-y-2">
            <h3 className="text-xs text-white/50">The voice they read in</h3>
            <Bars
              testId="voice"
              scale={A}
              rows={[
                { label: "Faith", value: where.faith, aside: share(where.faith, A) },
                { label: "General", value: where.general, aside: share(where.general, A) },
              ]}
            />
          </div>
        </div>
        <p className="max-w-prose text-xs leading-relaxed text-white/40">
          From the time zone each person&rsquo;s phone or browser gave, not a country: Europe/London covers more than
          England.
        </p>
      </section>
    </div>
  );
}
