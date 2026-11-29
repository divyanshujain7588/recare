import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, History } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";
import { formatMobile, formatPaise } from "@/lib/format";
import { formatDate, formatDateTime } from "@/lib/time";
import { getInvoice } from "@/server/services/billing";
import { InvoiceStatusBadge, Pill } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { RecordPaymentForm, ReversePaymentButton } from "@/components/billing/payment-panel";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Invoice" };

const METHOD = { CASH: "Cash", UPI: "UPI", CARD: "Card", ONLINE: "Online" } as const;

export default async function InvoicePage({ params }: PageProps<"/clinic/billing/[id]">) {
  const actor = await requirePageAccess("billing.view");
  const { id } = await params;
  let inv;
  try {
    inv = await getInvoice(actor, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const balance = inv.total - inv.amountPaid;
  const canPay = can(actor.role, "billing.manage") && balance > 0 && inv.status !== "CANCELLED";
  const canReverse = can(actor.role, "payment.reverse");

  return (
    <>
      <Link href="/clinic/billing" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All invoices
      </Link>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-xl font-semibold tracking-tight md:text-2xl">{inv.invoiceNumber}</h1>
            <InvoiceStatusBadge status={inv.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Issued {formatDateTime(inv.issuedAt)}
            {inv.createdBy ? ` by ${inv.createdBy.name}` : ""}
          </p>
        </div>
        <Button asChild variant="outline">
          <a href={`/api/invoices/${inv.id}/pdf`} target="_blank" rel="noopener">
            <Download /> Download PDF
          </a>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Patient</p>
                <Link href={`/clinic/patients/${inv.patient.id}`} className="font-medium hover:text-primary hover:underline">
                  {inv.patient.fullName}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {inv.patient.patientCode} · {formatMobile(inv.patient.mobile)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Doctor</p>
                <p className="font-medium">{inv.appointment?.doctor.user.name ?? "—"}</p>
                <p className="text-xs text-muted-foreground">{inv.appointment?.doctor.specialization}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Visit</p>
                <p className="font-medium">{inv.appointment ? formatDate(inv.appointment.startsAt) : "—"}</p>
                <p className="text-xs text-muted-foreground">{inv.appointment?.type === "ONLINE" ? "Online" : "In-person"}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Line items</CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Description</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead className="pr-4 text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inv.items.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell className="pl-4">{it.description}</TableCell>
                    <TableCell className="text-right tabular-nums">{it.quantity}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPaise(it.unitPrice)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{formatPaise(it.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <dl className="ml-auto w-full max-w-xs space-y-1.5 px-4 py-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular-nums">{formatPaise(inv.subtotal)}</dd>
              </div>
              {inv.discount ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Discount</dt>
                  <dd className="tabular-nums">− {formatPaise(inv.discount)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t pt-1.5 font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatPaise(inv.total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Paid</dt>
                <dd className="tabular-nums">{formatPaise(inv.amountPaid)}</dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt>Balance due</dt>
                <dd className="tabular-nums">{formatPaise(balance)}</dd>
              </div>
            </dl>
            {inv.notes ? <p className="border-t px-4 py-3 text-sm text-muted-foreground">Note: {inv.notes}</p> : null}
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Payment history</CardTitle>
              <CardDescription>{canReverse ? "As Clinic Admin you can reverse a payment." : "Only the Clinic Admin can reverse payments."}</CardDescription>
            </CardHeader>
            {inv.payments.length ? (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead className="hidden sm:table-cell">Received by</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="pr-4 text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inv.payments.map((p) => (
                    <TableRow key={p.id} className={p.status === "REVERSED" ? "text-muted-foreground" : undefined}>
                      <TableCell className="pl-4">
                        {formatDateTime(p.paidAt)}
                        {p.reference ? <span className="block text-xs text-muted-foreground">Ref: {p.reference}</span> : null}
                      </TableCell>
                      <TableCell>{METHOD[p.method]}</TableCell>
                      <TableCell className="hidden sm:table-cell">{p.receivedBy?.name ?? "—"}</TableCell>
                      <TableCell className={p.status === "REVERSED" ? "text-right line-through tabular-nums" : "text-right tabular-nums"}>
                        {formatPaise(p.amount)}
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        {p.status === "REVERSED" ? (
                          <span className="inline-flex flex-col items-end">
                            <Pill tone="red">Reversed</Pill>
                            <span className="mt-0.5 text-xs">
                              {p.reversedBy?.name}
                              {p.reversalReason ? `: ${p.reversalReason}` : ""}
                            </span>
                          </span>
                        ) : canReverse ? (
                          <ReversePaymentButton paymentId={p.id} amount={p.amount} />
                        ) : (
                          <Pill tone="green">Received</Pill>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState icon={History} title="No payments yet" />
            )}
          </Card>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle>{balance > 0 ? "Record payment" : "Fully paid"}</CardTitle>
            <CardDescription>
              {balance > 0 ? "Cash, UPI or card received at the desk. No online payment gateway." : "Nothing is due on this invoice."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canPay ? (
              <RecordPaymentForm invoiceId={inv.id} balance={balance} />
            ) : (
              <p className="text-2xl font-semibold tabular-nums">{formatPaise(inv.amountPaid)} received</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
