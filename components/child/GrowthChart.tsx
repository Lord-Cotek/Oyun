"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type GrowthPoint = { x: number; label: string; value: number };

/**
 * One measure over the child's age — the family's own numbers and nothing
 * else. No percentile bands: see lib/growth.ts.
 */
export function GrowthChart({ data, unit, byAge }: { data: GrowthPoint[]; unit: string; byAge: boolean }) {
  return (
    <div className="h-48 w-full" data-testid="growth-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="x"
            type="number"
            domain={["dataMin", "dataMax"]}
            // By age, ticks on whole months: "1.5m" reads as a measuring tape.
            {...(byAge
              ? {
                  ticks: Array.from(
                    { length: Math.max(1, Math.ceil(Math.max(...data.map((d) => d.x), 0)) + 1) },
                    (_, i) => i,
                  ).filter((m) => m >= Math.floor(Math.min(...data.map((d) => d.x)))),
                  allowDecimals: false,
                }
              : {})}
            tickFormatter={(v: number) => (byAge ? `${Math.round(v)} mo` : new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }))}
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-dm-mono)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
          />
          <YAxis
            domain={["auto", "auto"]}
            tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-dm-mono)" }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ stroke: "var(--border)" }}
            contentStyle={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontFamily: "var(--font-dm-mono)",
              fontSize: 12,
              color: "var(--ink)",
            }}
            labelFormatter={(_, p) => (p?.[0]?.payload as GrowthPoint | undefined)?.label ?? ""}
            formatter={(value) => [`${value} ${unit}`, ""]}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--accent)"
            strokeWidth={2}
            dot={{ fill: "var(--accent)", r: 3 }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
