import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, CircleDollarSign, IndianRupee, MessageCircle, Star, Undo2, UserX } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { formatPaise, titleCase } from "@/lib/format";
import { formatDateTime } from "@/lib/time";
import { getReports, listAuditLog } from "@/server/services/reports";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { SearchBox } from "@/components/doctor/search-box";
import { RevenueChart } from "@/components/dashboard/revenue-chart";
import { LockedFeature } from "@/components/plans/locked-feature";
import { featureOn } from "@/lib/plans";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Reports" };

const STATUS_ORDER = ["BOOKED", "CHECKED_IN", "WAITING", "IN_CONSULTATION", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
const SOURCE_LABEL: Record<string, string> = { CLINIC: "Reception", WHATSAPP: "WhatsApp bot", WALK_IN: "Walk-in" };

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[120px_1fr_40px] items-center gap-3 text-sm">
          <span className="truncate text-muted-foreground">{r.label}</span>
          <span className="h-2 rounded-full bg-muted">
            <span className="block h-2 rounded-full bg-primary" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function ReportsPage({ searchParams }: PageProps<"/clinic/reports">) {
  const actor = await requirePageAccess("reports.view");
  if (!featureOn(actor, "reports")) {
    return (
      <>
        <PageHeader title="Reports" description="Revenue, payments, appointments and patient feedback." />
        <LockedFeature feature="reports" plan={actor.clinicPlan} />
      </>
    );
  }
  const auditOn = featureOn(actor, "auditLog");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const [r, auditLog] = await Promise.all([
    getReports(actor, { days: 30 }),
    auditOn ? listAuditLog(actor, { q, page: typeof sp.page === "string" ? sp.page : undefined }) : Promise.resolve(null),
  ]);
  const a = r.appointments;
  const pageHref = (p: number) => `/clinic/reports?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) }).toString()}#audit`;

  return (
    <>
      <PageHeader title="Reports" description="Last 30 days: revenue, payments, appointments, patient feedback and audit activity." />

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <StatCard label="Collected" value={formatPaise(r.totals.collected)} hint={`Billed ${formatPaise(r.totals.billed)}`} icon={IndianRupee} />
        <StatCard label="Outstanding" value={formatPaise(r.totals.outstanding)} hint="On bills from this period" icon={CircleDollarSign} />
        <StatCard label="No-show rate" value={`${a.noShowRate}%`} hint={`${a.total} appointments`} icon={UserX} />
        <StatCard
          label="Patient rating"
          value={r.feedback.average != null ? `${r.feedback.average} / 5` : "—"}
          hint={`${r.feedback.count} responses on WhatsApp`}
          icon={Star}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Revenue overview</CardTitle>
            <CardDescription>Money collected per day (successful payments)</CardDescription>
          </CardHeader>
          <CardContent>
            <RevenueChart data={r.revenue} />
          </CardContent>
        </Card>

        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle>Payment summary</CardTitle>
            <CardDescription>By method, last 30 days</CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Method</TableHead>
                <TableHead className="text-right">Payments</TableHead>
                <TableHead className="pr-4 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.methods.map((m) => (
                <TableRow key={m.method}>
                  <TableCell className="pl-4">{m.method === "UPI" ? "UPI" : titleCase(m.method)}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.count}</TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{formatPaise(m.amount)}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="pl-4 text-muted-foreground">
                  <Undo2 className="mr-1 inline size-3.5" /> Reversed
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.totals.reversedCount}</TableCell>
                <TableCell className="pr-4 text-right tabular-nums">{formatPaise(r.totals.reversedAmount)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Appointments by status</CardTitle>
          </CardHeader>
          <CardContent>
            <Bars rows={STATUS_ORDER.map((s) => ({ label: titleCase(s), value: a.byStatus[s] ?? 0 }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Booked via</CardTitle>
            <CardDescription>
              <MessageCircle className="mr-1 inline size-3.5" />
              {a.bySource.WHATSAPP ?? 0} booked by patients on WhatsApp
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <Bars rows={Object.entries(SOURCE_LABEL).map(([k, label]) => ({ label, value: a.bySource[k] ?? 0 }))} />
            <Bars
              rows={[
                { label: "In-person", value: a.byType.IN_PERSON ?? 0 },
                { label: "Online", value: a.byType.ONLINE ?? 0 },
              ]}
            />
          </CardContent>
        </Card>
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle>By doctor</CardTitle>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Doctor</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Done</TableHead>
                <TableHead className="pr-4 text-right">No-show</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.byDoctor.map((d) => (
                <TableRow key={d.name}>
                  <TableCell className="pl-4">{d.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.total}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.completed}</TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{d.noShow}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>

      {r.feedback.recent.length ? (
        <Card className="mt-6 gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle>Latest feedback</CardTitle>
          </CardHeader>
          <ul className="divide-y">
            {r.feedback.recent.map((f, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="font-medium text-amber-600" aria-label={`${f.rating} out of 5`}>
                  {"★".repeat(f.rating)}
                  <span className="text-muted-foreground/40">{"★".repeat(5 - f.rating)}</span>
                </span>
                <span className="font-medium">{f.patient.fullName}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{f.comment ?? "No comment"}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(f.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {!auditLog ? (
        <div id="audit" className="mt-6">
          <LockedFeature feature="auditLog" plan={actor.clinicPlan} />
        </div>
      ) : (
      <Card id="audit" className="mt-6 gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Audit activity</CardTitle>
            <CardDescription>Who did what. Medical content is never stored in the log.</CardDescription>
          </div>
          <div className="w-full sm:w-64">
            <SearchBox placeholder="Filter by action or user" />
          </div>
        </CardHeader>
        {auditLog.rows.length ? (
          <>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">When</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead className="hidden pr-4 md:table-cell">Record</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditLog.rows.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="pl-4 whitespace-nowrap text-muted-foreground">{formatDateTime(l.createdAt)}</TableCell>
                    <TableCell>
                      {l.actor ? (
                        <>
                          {l.actor.name}
                          <span className="block text-xs text-muted-foreground">{ROLE_LABELS[l.actor.role]}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">{l.ipAddress === "system" ? "System (bot / reminders)" : "—"}</span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{l.action}</TableCell>
                    <TableCell className="hidden pr-4 text-xs text-muted-foreground md:table-cell">{l.entityType}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
              <span>{auditLog.total} entries</span>
              <div className="flex items-center gap-2">
                {auditLog.page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(auditLog.page - 1)}>
                      <ChevronLeft /> Previous
                    </Link>
                  </Button>
                ) : null}
                <span>
                  Page {auditLog.page} of {auditLog.pageCount}
                </span>
                {auditLog.page < auditLog.pageCount ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(auditLog.page + 1)}>
                      Next <ChevronRight />
                    </Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        ) : (
          <EmptyState title="No matching activity" />
        )}
      </Card>
      )}
    </>
  );
}
