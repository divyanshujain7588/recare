"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { BarChart3, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/format";
import { formatDateKey } from "@/lib/time";

type Point = { date: string; collected: number; billed: number };

function Tip({ active, payload, label }: TooltipContentProps<number, string>) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium">{formatDateKey(String(label))}</p>
      <p className="flex justify-between gap-4">
        <span className="text-muted-foreground">Collected</span>
        <span className="font-medium tabular-nums">{formatPaise(Number(payload[0]?.value ?? 0))}</span>
      </p>
    </div>
  );
}

/** Single series: money collected per day (successful payments). */
export function RevenueChart({ data }: { data: Point[] }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => setView(view === "chart" ? "table" : "chart")}>
          {view === "chart" ? <Table2 /> : <BarChart3 />}
          {view === "chart" ? "Table" : "Chart"}
        </Button>
      </div>
      {view === "chart" ? (
        <BarChart style={{ width: "100%", height: 240 }} responsive data={data} margin={{ top: 4, right: 4, left: 4, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="#E2E8F0" />
          <XAxis
            dataKey="date"
            tickFormatter={(d: string) => formatDateKey(d).split(", ")[1] ?? d}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#64748B" }}
            interval="preserveStartEnd"
            minTickGap={16}
          />
          <YAxis
            tickFormatter={(v: number) => (v >= 100000 ? `₹${Math.round(v / 100000)}k` : `₹${Math.round(v / 100)}`)}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#64748B" }}
            width={52}
          />
          <Tooltip content={(p) => <Tip {...(p as TooltipContentProps<number, string>)} />} cursor={{ fill: "#F1F5F9" }} />
          <Bar dataKey="collected" name="Collected" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      ) : (
        <div className="max-h-60 overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Date</th>
                <th className="px-3 py-2 text-right font-medium">Billed</th>
                <th className="px-3 py-2 text-right font-medium">Collected</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date} className="border-t">
                  <td className="px-3 py-1.5">{formatDateKey(d.date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatPaise(d.billed)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatPaise(d.collected)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
