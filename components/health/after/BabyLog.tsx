"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/ui/Confirm";
import { addBabyLog, babyLogBetween, clearBabyLog, removeBabyLog } from "@/app/health/after/actions";
import { BabyLogWeek, type WeekDay } from "@/components/health/after/BabyLogWeek";
import {
  FEED_HOWS,
  HOW_LABEL,
  KIND_LABEL,
  LOG_EXPECT,
  ago,
  countBetween,
  lastFeed,
  minutesLabel,
  type FeedHow,
  type LogEntry,
  type LogKind,
} from "@/lib/after-birth";

const DAY = 86_400_000;

/** Midnight today, on this phone. */
function startOfToday(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const localTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** What a line says: "Feed · bottle · 90 ml · 15 min", "Sleep · 1 h 20 min". */
function lineText(e: LogEntry): string {
  if (e.kind === "FEED") {
    return [`Feed · ${HOW_LABEL[(e.how as FeedHow) ?? "BOTH"].toLowerCase()}`, e.amountMl ? `${e.amountMl} ml` : null, e.minutes ? minutesLabel(e.minutes) : null]
      .filter(Boolean)
      .join(" · ");
  }
  if (e.kind === "SLEEP") return e.minutes ? `Sleep · ${minutesLabel(e.minutes)}` : "Sleep";
  return KIND_LABEL[e.kind as LogKind] ?? e.kind;
}

/** A local "YYYY-MM-DD" back to that midnight on this phone. */
function localMidnight(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/**
 * The baby's log — lib/after-birth.ts.
 *
 * One tap for a feed or a nappy, timed on the phone, and a sleep by how
 * long it lasted. Under the buttons: today's counts, how long since the last
 * feed and which side it was, the lines themselves, a week's small chart and
 * any earlier day to look back at. Days are the reader's own days, so everything that
 * depends on the clock is drawn once the page is on the phone.
 */
export function BabyLog({
  initial,
  babies,
}: {
  initial: LogEntry[];
  /** More than one only for twins and more; then each line is for one of them. */
  babies: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [entries, setEntries] = useState<LogEntry[]>(initial);
  const [now, setNow] = useState<number | null>(null);
  const [who, setWho] = useState<string | null>(babies.length > 1 ? babies[0].id : null);
  const [earlier, setEarlier] = useState("");
  // Optional details for the next feed, and the sleep form.
  const [ml, setMl] = useState("");
  const [feedMin, setFeedMin] = useState("");
  const [sleepMin, setSleepMin] = useState("");
  const [sleepFrom, setSleepFrom] = useState("");
  // Looking back at one earlier day.
  const [lookDay, setLookDay] = useState("");
  const [looked, setLooked] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const sig = JSON.stringify(initial);
  useEffect(() => setEntries(JSON.parse(sig) as LogEntry[]), [sig]);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // With twins, the counts and the "last feed" are for the baby chosen.
  const mine = useMemo(() => (who ? entries.filter((e) => e.childId === who) : entries), [entries, who]);
  const today = now === null ? null : startOfToday(now);
  const counts = today === null ? null : countBetween(mine, today, today + DAY);
  const yesterday = today === null ? null : countBetween(mine, today - DAY, today);
  const last = lastFeed(mine);
  // The last seven days, today included, for the small chart.
  const week: WeekDay[] =
    today === null
      ? []
      : Array.from({ length: 7 }, (_, i) => {
          const from = today - (6 - i) * DAY;
          const c = countBetween(mine, from, from + DAY);
          return {
            day: new Date(from).toLocaleDateString([], { weekday: "short" }),
            feeds: c.feeds,
            nappies: c.wet + c.dirty,
            sleepH: Math.round((c.sleepMin / 60) * 10) / 10,
          };
        });
  const lookedMine = looked === null ? null : who ? looked.filter((e) => e.childId === who) : looked;
  const shown = today === null ? [] : [...mine].filter((e) => new Date(e.at).getTime() >= today - DAY).sort((a, b) => (a.at < b.at ? 1 : -1));

  // "Last feed 2 h 10 min ago, left breast." The side matters: the next feed starts on the other.
  let lastText = "No feed written down yet.";
  if (now !== null && last) {
    const a = ago(now - new Date(last.at).getTime());
    const side = last.how === "LEFT" ? ", left breast" : last.how === "RIGHT" ? ", right breast" : last.how === "BOTTLE" ? ", bottle" : "";
    lastText = `Last feed ${a === "just now" ? a : `${a} ago`}${side}.`;
  }

  /** The moment to record: now, or the earlier time typed in (today, or yesterday if that would be ahead of now). */
  function when(): string {
    const at = new Date();
    if (earlier) {
      const [h, m] = earlier.split(":").map(Number);
      at.setHours(h, m, 0, 0);
      if (at.getTime() > Date.now() + 60_000) at.setTime(at.getTime() - DAY);
    }
    return at.toISOString();
  }

  function add(kind: LogKind, how: FeedHow | null) {
    setError(null);
    let at = when();
    const amountMl = kind === "FEED" && how === "BOTTLE" && ml ? Number(ml) : null;
    const minutes = kind === "FEED" && feedMin ? Number(feedMin) : kind === "SLEEP" && sleepMin ? Number(sleepMin) : null;
    if (kind === "SLEEP") {
      if (!minutes) {
        setError("How long did the sleep last?");
        return;
      }
      // A sleep is kept by when it began: the time typed, or now less its length.
      const began = new Date();
      if (sleepFrom) {
        const [h, m] = sleepFrom.split(":").map(Number);
        began.setHours(h, m, 0, 0);
        if (began.getTime() > Date.now() + 60_000) began.setTime(began.getTime() - DAY);
      } else began.setTime(began.getTime() - minutes * 60_000);
      at = began.toISOString();
    }
    const temp = `new-${at}-${kind}`;
    setEntries((xs) => [...xs, { id: temp, kind, how, childId: who, at, amountMl, minutes }]);
    setEarlier("");
    if (kind === "FEED") {
      setMl("");
      setFeedMin("");
    } else if (kind === "SLEEP") {
      setSleepMin("");
      setSleepFrom("");
    }
    start(async () => {
      const res = await addBabyLog({ kind, how, at, childId: who, amountMl, minutes });
      if (!res.ok) {
        setError(res.error);
        setEntries((xs) => xs.filter((x) => x.id !== temp));
      } else {
        setEntries((xs) => xs.map((x) => (x.id === temp ? { ...x, id: res.id, at: res.at } : x)));
      }
      router.refresh();
    });
  }

  function look(day: string) {
    setLookDay(day);
    setLooked(null);
    if (!day) return;
    const from = localMidnight(day);
    start(async () => {
      const res = await babyLogBetween(new Date(from).toISOString(), new Date(from + DAY).toISOString());
      if (!res.ok) setError(res.error);
      else setLooked(res.entries);
    });
  }

  function remove(id: string) {
    setEntries((xs) => xs.filter((x) => x.id !== id));
    setLooked((xs) => (xs ? xs.filter((x) => x.id !== id) : xs));
    start(async () => {
      if (!id.startsWith("new-")) {
        const res = await removeBabyLog(id);
        if (!res.ok) setError(res.error);
      }
      router.refresh();
    });
  }

  const btn =
    "inline-flex min-h-[3.25rem] items-center justify-center rounded-xl border border-accent/60 px-3 text-center font-mono text-xs text-accent hover:bg-accent/[0.06]";
  const stat = "rounded-xl border border-border bg-bg/40 px-3 py-2.5 text-center";

  return (
    <div>
      {babies.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Which baby">
          {babies.map((b) => (
            <button
              key={b.id}
              type="button"
              aria-pressed={who === b.id}
              onClick={() => setWho(b.id)}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 font-mono text-xs ${
                who === b.id ? "border-accent bg-accent/[0.1] text-accent" : "border-border text-muted hover:border-accent hover:text-accent"
              }`}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-4 gap-2" data-testid="log-counts">
        <div className={stat}>
          <p className="font-serif text-2xl tabular-nums text-ink">{counts ? counts.feeds : "–"}</p>
          <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Feeds today</p>
        </div>
        <div className={stat}>
          <p className="font-serif text-2xl tabular-nums text-ink">{counts ? counts.wet : "–"}</p>
          <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Wet</p>
        </div>
        <div className={stat}>
          <p className="font-serif text-2xl tabular-nums text-ink">{counts ? counts.dirty : "–"}</p>
          <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Dirty</p>
        </div>
        <div className={stat}>
          <p className="font-serif text-2xl tabular-nums text-ink">{counts ? (counts.sleepMin ? `${Math.round((counts.sleepMin / 60) * 10) / 10}h` : "0") : "–"}</p>
          <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Sleep</p>
        </div>
      </div>
      <p className="mt-2 prose-serif-xs text-muted" data-testid="log-last" aria-live="polite">
        {now === null ? " " : lastText}
        {yesterday && yesterday.feeds + yesterday.wet + yesterday.dirty + yesterday.sleepMin > 0 &&
          ` Yesterday: ${yesterday.feeds} feeds, ${yesterday.wet} wet, ${yesterday.dirty} dirty${yesterday.sleepMin ? `, ${minutesLabel(yesterday.sleepMin)} of sleep` : ""}.`}
      </p>

      <div className="mt-4">
        <p className="mb-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">A feed</p>
        {/* Optional, for whoever is asked at the clinic: kept with the next feed tapped. */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 prose-serif-xs text-muted">
            Bottle
            <input
              aria-label="Bottle amount in millilitres"
              inputMode="numeric"
              value={ml}
              onChange={(e) => setMl(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
              placeholder="ml"
              className="w-16 rounded-lg border border-border bg-bg px-2 py-1.5 font-mono text-base text-ink focus:border-accent focus:outline-none sm:text-sm"
            />
          </label>
          <label className="flex items-center gap-1.5 prose-serif-xs text-muted">
            for
            <input
              aria-label="How many minutes the feed lasted"
              inputMode="numeric"
              value={feedMin}
              onChange={(e) => setFeedMin(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
              placeholder="min"
              className="w-16 rounded-lg border border-border bg-bg px-2 py-1.5 font-mono text-base text-ink focus:border-accent focus:outline-none sm:text-sm"
            />
          </label>
          <span className="prose-serif-xs text-muted">optional</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {FEED_HOWS.map((h) => (
            <button key={h} type="button" onClick={() => add("FEED", h)} className={btn}>
              {HOW_LABEL[h]}
            </button>
          ))}
        </div>
        <p className="mb-2 mt-4 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">A nappy</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => add("WET", null)} className={btn}>
            Wet
          </button>
          <button type="button" onClick={() => add("DIRTY", null)} className={btn}>
            Dirty
          </button>
        </div>
        <p className="mb-2 mt-4 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">A sleep</p>
        <div className="flex flex-wrap items-center gap-2" data-testid="log-sleep">
          <label className="flex items-center gap-1.5 prose-serif-xs text-muted">
            Slept for
            <input
              aria-label="How many minutes the sleep lasted"
              inputMode="numeric"
              value={sleepMin}
              onChange={(e) => setSleepMin(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
              placeholder="min"
              className="w-16 rounded-lg border border-border bg-bg px-2 py-1.5 font-mono text-base text-ink focus:border-accent focus:outline-none sm:text-sm"
            />
          </label>
          <label className="flex items-center gap-1.5 prose-serif-xs text-muted">
            from
            <input
              aria-label="When the sleep began"
              type="time"
              value={sleepFrom}
              onChange={(e) => setSleepFrom(e.target.value)}
              className="rounded-lg border border-border bg-bg px-2 py-1.5 font-mono text-base text-ink focus:border-accent focus:outline-none sm:text-sm"
            />
          </label>
          <button type="button" onClick={() => add("SLEEP", null)} className={`${btn} min-h-11`}>
            Keep the sleep
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="log-earlier" className="prose-serif-xs text-muted">
            It was earlier, at
          </label>
          <input
            id="log-earlier"
            type="time"
            value={earlier}
            onChange={(e) => setEarlier(e.target.value)}
            className="rounded-lg border border-border bg-bg px-2 py-1.5 font-mono text-sm text-ink focus:border-accent focus:outline-none"
          />
          {earlier && (
            <button type="button" onClick={() => setEarlier("")} className="tap font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4">
              Now instead
            </button>
          )}
        </div>
      </div>

      {error && <p className="mt-3 prose-serif-xs text-negative">{error}</p>}

      {shown.length > 0 && today !== null && (
        <div className="mt-5">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Today and yesterday</p>
            <ConfirmButton
              press="none"
              word="Clear the log"
              describe="every line in the baby's log"
              onConfirm={async () => {
                const res = await clearBabyLog();
                if (!res.ok) {
                  setError(res.error);
                  return { ok: false };
                }
                setEntries([]);
                router.refresh();
              }}
              className="py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-negative"
            />
          </div>
          <ul className="overflow-hidden rounded-2xl border border-border bg-surface">
            {shown.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2 last:border-b-0">
                <span className="min-w-0 prose-serif-sm text-ink">
                  <span className="mr-2 font-mono text-xs tabular-nums text-muted">
                    {new Date(e.at).getTime() < today ? "Yesterday " : ""}
                    {localTime(e.at)}
                  </span>
                  {lineText(e)}
                </span>
                <button
                  type="button"
                  aria-label={`Remove the ${(KIND_LABEL[e.kind as LogKind] ?? "line").toLowerCase()} at ${localTime(e.at)}`}
                  onClick={() => remove(e.id)}
                  className="-mr-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:text-negative"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {week.some((d) => d.feeds + d.nappies + d.sleepH > 0) && (
        <div className="mt-5">
          <p className="mb-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">The last seven days</p>
          <BabyLogWeek days={week} />
        </div>
      )}

      <div className="mt-5" data-testid="log-look-back">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="log-look" className="prose-serif-xs text-muted">
            Look back at a day
          </label>
          <input
            id="log-look"
            type="date"
            value={lookDay}
            max={today === null ? undefined : new Date(today).toLocaleDateString("en-CA")}
            onChange={(e) => look(e.target.value)}
            className="rounded-lg border border-border bg-bg px-2 py-1.5 font-mono text-base text-ink focus:border-accent focus:outline-none sm:text-sm [color-scheme:dark]"
          />
          {lookDay && (
            <button type="button" onClick={() => look("")} className="tap font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4">
              Close
            </button>
          )}
        </div>
        {lookDay && lookedMine !== null && (
          (() => {
            const from = localMidnight(lookDay);
            const c = countBetween(lookedMine, from, from + DAY);
            return (
              <div className="mt-2">
                <p className="prose-serif-xs text-muted">
                  {new Date(from).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}: {c.feeds} feeds, {c.wet} wet, {c.dirty} dirty
                  {c.sleepMin ? `, ${minutesLabel(c.sleepMin)} of sleep` : ""}
                  {c.bottleMl ? `, ${c.bottleMl} ml by bottle` : ""}.
                </p>
                {lookedMine.length === 0 ? (
                  <p className="mt-1 prose-serif-xs text-muted">Nothing was written down that day.</p>
                ) : (
                  <ul className="mt-2 overflow-hidden rounded-2xl border border-border bg-surface">
                    {[...lookedMine].sort((a, b) => (a.at < b.at ? 1 : -1)).map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2 last:border-b-0">
                        <span className="min-w-0 prose-serif-sm text-ink">
                          <span className="mr-2 font-mono text-xs tabular-nums text-muted">{localTime(e.at)}</span>
                          {lineText(e)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove the ${(KIND_LABEL[e.kind as LogKind] ?? "line").toLowerCase()} at ${localTime(e.at)}`}
                          onClick={() => remove(e.id)}
                          className="-mr-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:text-negative"
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })()
        )}
      </div>

      <p className="mt-4 max-w-prose prose-serif-xs text-muted">{LOG_EXPECT}</p>
    </div>
  );
}
