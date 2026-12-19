"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type WeekDay = { day: string; feeds: number; nappies: number; sleepH: number };

/**
 * The last seven days of the baby's log, side by side: feeds, nappies and
 * hours of sleep written down. Only what was tapped — a quiet day on the
 * chart may only be a day nobody had a hand free.
 */
export function BabyLogWeek({ days }: { days: WeekDay[] }) {
  return (
    <div className="h-48 w-full" data-testid="log-week">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={days} margin={{ top: 8, right: 4, bottom: 0, left: -24 }} barGap={1}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="day" tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-dm-mono)" }} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
          <YAxis allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-dm-mono)" }} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ fill: "var(--border)", opacity: 0.3 }}
            contentStyle={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontFamily: "var(--font-dm-mono)",
              fontSize: 12,
              color: "var(--ink)",
            }}
          />
          <Legend wrapperStyle={{ fontFamily: "var(--font-dm-mono)", fontSize: 11, color: "var(--muted)" }} />
          <Bar dataKey="feeds" name="Feeds" fill="var(--accent)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="nappies" name="Nappies" fill="var(--accent2)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="sleepH" name="Sleep (h)" fill="var(--muted)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
