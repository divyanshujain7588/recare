import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, CircleDollarSign, FileText, IndianRupee, Receipt, Wallet } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { formatPaise } from "@/lib/format";
import { formatDate } from "@/lib/time";
import { getRevenue, INVOICE_PAGE_SIZE, listInvoices, listReadyToBill } from "@/server/services/billing";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { InvoiceStatusBadge } from "@/components/shared/status-badge";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { BillingToolbar } from "@/components/billing/billing-toolbar";
import { ReadyToBill } from "@/components/billing/ready-to-bill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Billing" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function BillingPage({ searchParams }: PageProps<"/clinic/billing">) {
  const actor = await requirePageAccess("billing.view");
  const sp = await searchParams;
  const isAdmin = can(actor.role, "revenue.clinic.view");
  const [list, ready, revenue] = await Promise.all([
    listInvoices(actor, { q: str(sp.q), status: str(sp.status) as never, from: str(sp.from), to: str(sp.to), page: str(sp.page) as never }),
    listReadyToBill(actor),
    isAdmin ? getRevenue(actor) : Promise.resolve(null),
  ]);
  const f = list.filters;

  const pageHref = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: f.q, status: f.status, from: f.from, to: f.to })) if (v) q.set(k, v);
    q.set("page", String(p));
    return `/clinic/billing?${q.toString()}`;
  };

  return (
    <>
      <AutoRefresh intervalMs={15_000} />
      <PageHeader title="Billing" description="Bill completed consultations, record payments and download invoices." />

      {revenue ? (
        <div className="mb-6 grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <StatCard label="Collected today" value={formatPaise(revenue.collectedToday)} hint={`Billed ${formatPaise(revenue.billedToday)}`} icon={Wallet} />
          <StatCard label="Collected this month" value={formatPaise(revenue.collectedMonth)} hint={`Billed ${formatPaise(revenue.billedMonth)}`} icon={IndianRupee} />
          <StatCard label="Outstanding" value={formatPaise(revenue.outstanding)} hint="Unpaid and part-paid bills" icon={CircleDollarSign} />
          <StatCard label="Consultations this month" value={revenue.consultationsMonth} hint="Completed, all doctors" icon={FileText} />
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <div className="mb-4">
            <BillingToolbar />
          </div>
          <Card className="gap-0 py-0">
            {list.rows.length ? (
              <>
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-4">Invoice</TableHead>
                      <TableHead>Patient</TableHead>
                      <TableHead className="hidden lg:table-cell">Doctor</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead className="hidden text-right sm:table-cell">Paid</TableHead>
                      <TableHead className="pr-4">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.rows.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="pl-4">
                          <Link href={`/clinic/billing/${inv.id}`} className="font-mono text-xs font-medium hover:text-primary hover:underline">
                            {inv.invoiceNumber}
                          </Link>
                          <span className="block text-xs text-muted-foreground">{formatDate(inv.issuedAt)}</span>
                        </TableCell>
                        <TableCell>
                          <span className="block font-medium">{inv.patient.fullName}</span>
                          <span className="text-xs text-muted-foreground">{inv.patient.patientCode}</span>
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">{inv.appointment?.doctor.user.name ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPaise(inv.total)}</TableCell>
                        <TableCell className="hidden text-right tabular-nums sm:table-cell">{formatPaise(inv.amountPaid)}</TableCell>
                        <TableCell className="pr-4">
                          <InvoiceStatusBadge status={inv.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm text-muted-foreground">
                  <span>
                    {list.total} invoices · billed {formatPaise(list.billed)} · collected {formatPaise(list.collected)}
                  </span>
                  <div className="flex items-center gap-2">
                    {list.page > 1 ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={pageHref(list.page - 1)}>
                          <ChevronLeft /> Previous
                        </Link>
                      </Button>
                    ) : null}
                    <span>
                      Page {list.page} of {list.pageCount}
                    </span>
                    {list.page < list.pageCount ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={pageHref(list.page + 1)}>
                          Next <ChevronRight />
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                icon={Receipt}
                title={Object.values({ q: f.q, s: f.status, a: f.from, b: f.to }).some(Boolean) ? "No invoices match these filters" : "No invoices yet"}
                description={`Showing ${INVOICE_PAGE_SIZE} per page. Create invoices from completed visits.`}
              />
            )}
          </Card>
        </div>

        <Card className="gap-0 self-start py-0">
          <CardHeader className="border-b py-4">
            <CardTitle>Ready to bill</CardTitle>
            <CardDescription>Completed in the last 30 days, not yet billed</CardDescription>
          </CardHeader>
          <CardContent className="max-h-[560px] overflow-y-auto px-0">
            <ReadyToBill rows={ready} canCreate={can(actor.role, "billing.manage")} initialBill={str(sp.bill) ?? null} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
