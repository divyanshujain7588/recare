"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { BarChart3, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDateKey } from "@/lib/time";

export type ActivityPoint = { date: string; completed: number; upcoming: number; cancelled: number };

// Categorical slots in fixed order, validated for CVD separation on a white surface.
const SERIES = [
  { key: "completed", label: "Completed", color: "#2563EB" },
  { key: "upcoming", label: "Scheduled / in progress", color: "#F47230" },
  { key: "cancelled", label: "Cancelled / no-show", color: "#00B894" },
] as const;

function ChartTooltip({ active, payload, label }: TooltipContentProps<number, string>) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + Number(p.value ?? 0), 0);
  return (
    <div className="min-w-44 rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1.5 font-medium text-foreground">{formatDateKey(String(label))}</p>
      {[...payload].reverse().map((p) => (
        <div key={String(p.dataKey)} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-sm" style={{ background: p.color }} />
            {p.name}
          </span>
          <span className="font-medium text-foreground tabular-nums">{p.value}</span>
        </div>
      ))}
      <div className="mt-1 flex justify-between border-t pt-1 text-muted-foreground">
        <span>Total</span>
        <span className="font-medium text-foreground tabular-nums">{total}</span>
      </div>
    </div>
  );
}

export function ActivityChart({ data, today }: { data: ActivityPoint[]; today: string }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const short = (d: string) => (d === today ? "Today" : formatDateKey(d).split(", ")[1] ?? d);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setView(view === "chart" ? "table" : "chart")}
          aria-label={view === "chart" ? "Show as table" : "Show as chart"}
        >
          {view === "chart" ? <Table2 /> : <BarChart3 />}
          {view === "chart" ? "Table" : "Chart"}
        </Button>
      </div>

      {view === "chart" ? (
        <BarChart
          style={{ width: "100%", height: 240 }}
          responsive
          data={data}
          margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
          barCategoryGap="28%"
        >
          <CartesianGrid vertical={false} stroke="#E2E8F0" />
          <XAxis
            dataKey="date"
            tickFormatter={short}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#64748B" }}
            interval="preserveStartEnd"
            minTickGap={8}
          />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#64748B" }} width={40} />
          <Tooltip content={(p) => <ChartTooltip {...(p as TooltipContentProps<number, string>)} />} cursor={{ fill: "#F1F5F9" }} />
          {SERIES.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId="a"
              fill={s.color}
              stroke="#FFFFFF"
              strokeWidth={1}
              radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={28}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      ) : (
        <div className="max-h-60 overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Date</th>
                {SERIES.map((s) => (
                  <th key={s.key} className="px-3 py-2 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date} className="border-t">
                  <td className="px-3 py-1.5">{formatDateKey(d.date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.completed}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.upcoming}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.cancelled}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
