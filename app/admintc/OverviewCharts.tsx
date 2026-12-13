import Link from "next/link";

/**
 * The few drawings the overview needs, drawn on the server as plain SVG and
 * HTML — no chart library, nothing that runs in the browser. One colour for
 * every mark, because every chart here is one series: identity comes from the
 * title above it, never from the hue.
 */

/** The one mark colour, and a quieter step of it for a week still running. */
const MARK = "#7cc4b0";
const MARK_SOFT = "#7cc4b066";

export const H2 = "font-mono text-[0.6875rem] uppercase tracking-widest text-white/40";
const CARD = "rounded border border-white/10 bg-[#141416]";

const fmt = (n: number) => n.toLocaleString("en-GB");
const weekLabel = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** A round number at or just above `n`, for the top of an axis. */
function niceMax(n: number): number {
  if (n <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

/** A bar with rounded top corners sitting square on the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return "";
  const r = Math.min(3, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Twelve weeks as columns, the running week last and paler. Each column has
 * a hover title over its full height, and the numbers are one tap away as a
 * table underneath.
 */
export function WeekChart({
  title,
  weeks,
  noun,
  testId,
}: {
  title: string;
  weeks: { start: Date; value: number }[];
  noun: string;
  testId: string;
}) {
  const W = 360;
  const H = 150;
  const left = 30;
  const right = 6;
  const top = 10;
  const bottom = 22;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const max = niceMax(Math.max(0, ...weeks.map((w) => w.value)));
  const slot = plotW / Math.max(1, weeks.length);
  const barW = Math.max(4, slot - 6);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const last = weeks.length - 1;
  const total = weeks.reduce((s, w) => s + w.value, 0);
  const latest = weeks[last]?.value ?? 0;
  const before = weeks[last - 1]?.value ?? 0;

  return (
    <figure className={`${CARD} p-4`} data-testid={testId}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className={H2}>{title}</span>
        <span className="font-mono text-[0.6875rem] text-white/40">
          {fmt(latest)} so far this week · {fmt(before)} last week · {fmt(total)} in 12 weeks
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-3 block h-auto w-full"
        role="img"
        aria-label={`${title}: ${weeks.map((w) => `week of ${weekLabel(w.start)} ${w.value}`).join(", ")}`}
      >
        {[0, max / 2, max].map((t) => (
          <g key={t}>
            <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke="#ffffff" strokeOpacity={t === 0 ? 0.25 : 0.07} />
            <text x={left - 6} y={y(t) + 3} textAnchor="end" fontSize="9" fill="#ffffff" fillOpacity="0.4" className="font-mono">
              {fmt(t)}
            </text>
          </g>
        ))}
        {weeks.map((w, i) => {
          const x = left + i * slot + (slot - barW) / 2;
          const h = (w.value / max) * plotH;
          return (
            <g key={i}>
              <path d={barPath(x, top + plotH - h, barW, h)} fill={i === last ? MARK_SOFT : MARK} />
              {/* The hover target is the whole column, not just the bar. */}
              <rect x={left + i * slot} y={top} width={slot} height={plotH} fill="transparent">
                <title>
                  {`Week of ${weekLabel(w.start)}${i === last ? " (so far)" : ""}: ${fmt(w.value)} ${noun}`}
                </title>
              </rect>
            </g>
          );
        })}
        {[0, Math.floor(last / 2), last].map((i) =>
          weeks[i] ? (
            <text
              key={i}
              x={left + i * slot + slot / 2}
              y={H - 6}
              textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"}
              fontSize="9"
              fill="#ffffff"
              fillOpacity="0.4"
              className="font-mono"
            >
              {i === last ? "This week" : weekLabel(weeks[i].start)}
            </text>
          ) : null,
        )}
      </svg>
      <details className="mt-2">
        <summary className="cursor-pointer font-mono text-[0.6875rem] uppercase tracking-widest text-white/35 hover:text-white/60">
          Show as a table
        </summary>
        <table className="mt-2 w-full font-mono text-xs tabular-nums">
          <thead>
            <tr className="text-left text-white/40">
              <th className="py-1 font-normal">Week of</th>
              <th className="py-1 text-right font-normal">{noun}</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w, i) => (
              <tr key={i} className="border-t border-white/5">
                <td className="py-1 text-white/60">
                  {weekLabel(w.start)}
                  {i === last ? " (so far)" : ""}
                </td>
                <td className="py-1 text-right text-white">{fmt(w.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

export interface BarRow {
  label: string;
  value: number;
  /** A small line under the label: a share, a drop, a second count. */
  aside?: string;
  href?: string;
}

/**
 * Labelled horizontal bars against one scale, value printed beside each —
 * so nothing depends on reading the length alone.
 */
export function Bars({
  rows,
  scale,
  testId,
}: {
  rows: BarRow[];
  /** What a full bar means. Defaults to the largest value. */
  scale?: number;
  testId?: string;
}) {
  const max = Math.max(1, scale ?? Math.max(0, ...rows.map((r) => r.value)));
  return (
    <ul className={`${CARD} divide-y divide-white/5`} data-testid={testId}>
      {rows.map((r) => {
        const pct = Math.min(100, (r.value / max) * 100);
        const label = (
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-white/80">{r.label}</span>
            <span className="shrink-0 font-mono text-sm tabular-nums text-white">{fmt(r.value)}</span>
          </span>
        );
        return (
          <li key={r.label} className="px-4 py-2.5" data-testid="bar-row">
            {r.href ? (
              <Link href={r.href} className="block hover:underline decoration-white/30 underline-offset-4">
                {label}
              </Link>
            ) : (
              label
            )}
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
              <span
                className="block h-full rounded-full"
                style={{ width: `${pct}%`, background: MARK, minWidth: r.value > 0 ? 3 : 0 }}
              />
            </span>
            {r.aside && <span className="mt-1 block font-mono text-[0.6875rem] text-white/40">{r.aside}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** "42%", or "—" when there is nothing to take a share of. */
export function share(n: number, of: number): string {
  if (of <= 0) return "—";
  const p = (n / of) * 100;
  return `${p > 0 && p < 1 ? "<1" : Math.round(p)}%`;
}
