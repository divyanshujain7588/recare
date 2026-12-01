import type { Prisma } from "@prisma/client";
import { db, textContains } from "@/lib/db";
import { assertPaymentFits, BillingError, computeInvoiceTotals, invoiceStatusFor, rupeesToPaise } from "@/lib/billing";
import { AppError, conflict, forbidden, isUniqueViolation, notFound } from "@/lib/errors";
import { addDays, dayRange, toDateKey } from "@/lib/time";
import { invoiceCreateSchema, invoiceFilterSchema, paymentCreateSchema, paymentReverseSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import { deliverNotifications, queueInvoiceNotice, queuePaymentNotice } from "@/server/notifications/service";
import { actorUserId, assertCan, audit, type ActorContext } from "./context";

export const INVOICE_PAGE_SIZE = 15;

function billingError(err: unknown): never {
  if (err instanceof BillingError) throw new AppError("VALIDATION", err.message);
  throw err;
}

/** Completed visits in the last 30 days that have no invoice yet. */
export async function listReadyToBill(actor: ActorContext) {
  assertCan(actor, "billing.view");
  return db.appointment.findMany({
    where: {
      clinicId: actor.clinicId,
      status: "COMPLETED",
      invoice: null,
      startsAt: { gte: dayRange(addDays(toDateKey(), -30)).start },
    },
    select: {
      id: true,
      startsAt: true,
      type: true,
      patient: { select: { id: true, fullName: true, patientCode: true } },
      doctor: { select: { id: true, consultationFee: true, user: { select: { name: true } } } },
    },
    orderBy: { startsAt: "desc" },
  });
}

/** Default lines for a new invoice: the doctor's consultation fee. No medical data is read. */
export async function getInvoiceDefaults(actor: ActorContext, appointmentId: string) {
  assertCan(actor, "billing.manage");
  const appt = await db.appointment.findFirst({
    where: { id: appointmentId, clinicId: actor.clinicId },
    select: {
      id: true,
      status: true,
      startsAt: true,
      type: true,
      invoice: { select: { id: true } },
      patient: { select: { id: true, fullName: true, patientCode: true } },
      doctor: { select: { consultationFee: true, user: { select: { name: true } } } },
    },
  });
  if (!appt) throw notFound("Appointment");
  return appt;
}

type InvoiceLine = { kind: Prisma.InvoiceItemCreateWithoutInvoiceInput["kind"]; description: string; quantity: number; unitPrice: number };

/** Creates an invoice (and queues its WhatsApp notice) inside a transaction. Callers check permissions. */
export async function createInvoiceTx(
  tx: Prisma.TransactionClient,
  input: {
    clinicId: string;
    appointmentId: string;
    patientId: string;
    items: InvoiceLine[];
    totals: ReturnType<typeof computeInvoiceTotals>;
    notes: string | null;
    createdById: string | null;
  },
) {
  const clinic = await tx.clinic.update({
    where: { id: input.clinicId },
    data: { invoiceSeq: { increment: 1 } },
    select: { code: true, invoiceSeq: true },
  });
  const invoice = await tx.invoice.create({
    data: {
      clinicId: input.clinicId,
      invoiceNumber: `INV-${clinic.code}-${String(clinic.invoiceSeq).padStart(6, "0")}`,
      patientId: input.patientId,
      appointmentId: input.appointmentId,
      subtotal: input.totals.subtotal,
      discount: input.totals.discount,
      tax: 0,
      total: input.totals.total,
      amountPaid: 0,
      status: invoiceStatusFor(input.totals.total, 0),
      issuedAt: new Date(),
      notes: input.notes,
      createdById: input.createdById,
      items: {
        create: input.items.map((it, i) => ({
          clinicId: input.clinicId,
          kind: it.kind,
          description: it.description,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          amount: input.totals.lineAmounts[i]!,
          sortOrder: i,
        })),
      },
    },
    select: { id: true, invoiceNumber: true, total: true },
  });
  const notice = await queueInvoiceNotice(tx, invoice.id);
  return { invoice, notice };
}

/**
 * The bill is made the moment the doctor completes the visit: one line with the doctor's consultation fee.
 * Skipped when the fee is zero or the visit already has a bill. Reception then only records the payment.
 */
export async function autoBillVisit(tx: Prisma.TransactionClient, actor: ActorContext, appointmentId: string) {
  const appt = await tx.appointment.findFirst({
    where: { id: appointmentId, clinicId: actor.clinicId },
    select: {
      id: true,
      type: true,
      patientId: true,
      invoice: { select: { id: true } },
      doctor: { select: { consultationFee: true, user: { select: { name: true } } } },
    },
  });
  if (!appt || appt.invoice || appt.doctor.consultationFee <= 0) return null;
  const items: InvoiceLine[] = [
    {
      kind: "CONSULTATION",
      description: `${appt.type === "ONLINE" ? "Online consultation" : "Consultation"} - ${appt.doctor.user.name}`,
      quantity: 1,
      unitPrice: appt.doctor.consultationFee,
    },
  ];
  const totals = computeInvoiceTotals(items, 0);
  const res = await createInvoiceTx(tx, {
    clinicId: actor.clinicId,
    appointmentId: appt.id,
    patientId: appt.patientId,
    items,
    totals,
    notes: null,
    createdById: actorUserId(actor),
  });
  await audit(tx, actor, "invoice.auto", "Invoice", res.invoice.id, { total: res.invoice.total, appointmentId: appt.id });
  return res.notice;
}

export async function createInvoice(actor: ActorContext, raw: unknown) {
  assertCan(actor, "billing.manage");
  const input = invoiceCreateSchema.parse(raw);
  const appt = await db.appointment.findFirst({
    where: { id: input.appointmentId, clinicId: actor.clinicId },
    select: { id: true, status: true, patientId: true, invoice: { select: { invoiceNumber: true } } },
  });
  if (!appt) throw notFound("Appointment");
  if (appt.status !== "COMPLETED") throw conflict("Invoices can only be created for completed consultations.");
  if (appt.invoice) throw conflict(`This visit is already billed (${appt.invoice.invoiceNumber}).`);

  let totals;
  try {
    totals = computeInvoiceTotals(
      input.items.map((i) => ({ quantity: i.quantity, unitPrice: rupeesToPaise(i.unitPriceRupees) })),
      rupeesToPaise(input.discountRupees),
    );
  } catch (err) {
    billingError(err);
  }

  let notice: string | null = null;
  try {
    const created = await db.$transaction(async (tx) => {
      const res = await createInvoiceTx(tx, {
        clinicId: actor.clinicId,
        appointmentId: appt.id,
        patientId: appt.patientId,
        items: input.items.map((it) => ({ kind: it.kind, description: it.description, quantity: it.quantity, unitPrice: rupeesToPaise(it.unitPriceRupees) })),
        totals,
        notes: input.notes ?? null,
        createdById: actorUserId(actor),
      });
      notice = res.notice;
      await audit(tx, actor, "invoice.create", "Invoice", res.invoice.id, { total: res.invoice.total, appointmentId: appt.id });
      return res.invoice;
    });
    await deliverNotifications([notice]);
    return created;
  } catch (err) {
    // Two desks billing the same visit at once: the unique appointmentId on Invoice rejects the second.
    if (isUniqueViolation(err)) throw conflict("This visit has just been billed by someone else.");
    throw err;
  }
}

export async function listInvoices(actor: ActorContext, raw: z.input<typeof invoiceFilterSchema>) {
  assertCan(actor, "billing.view");
  const f = invoiceFilterSchema.parse(raw);
  const page = f.page ?? 1;
  const where: Prisma.InvoiceWhereInput = { clinicId: actor.clinicId };
  if (f.status) where.status = f.status;
  if (f.from || f.to) {
    where.issuedAt = {
      ...(f.from ? { gte: dayRange(f.from).start } : {}),
      ...(f.to ? { lt: dayRange(f.to).end } : {}),
    };
  }
  if (f.q) {
    where.OR = [
      { invoiceNumber: { contains: f.q.toUpperCase() } },
      { patient: { fullName: textContains(f.q) } },
      { patient: { patientCode: { contains: f.q.toUpperCase() } } },
      { patient: { mobile: { contains: f.q.replace(/\s/g, "") } } },
    ];
  }
  const [rows, total, sums] = await Promise.all([
    db.invoice.findMany({
      where,
      select: {
        id: true,
        invoiceNumber: true,
        issuedAt: true,
        total: true,
        amountPaid: true,
        status: true,
        patient: { select: { id: true, fullName: true, patientCode: true } },
        appointment: { select: { doctor: { select: { user: { select: { name: true } } } } } },
      },
      orderBy: { issuedAt: "desc" },
      skip: (page - 1) * INVOICE_PAGE_SIZE,
      take: INVOICE_PAGE_SIZE,
    }),
    db.invoice.count({ where }),
    db.invoice.aggregate({ where, _sum: { total: true, amountPaid: true } }),
  ]);
  return {
    rows,
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / INVOICE_PAGE_SIZE)),
    filters: f,
    billed: sums._sum.total ?? 0,
    collected: sums._sum.amountPaid ?? 0,
  };
}

export const INVOICE_DETAIL_SELECT = {
  id: true,
  invoiceNumber: true,
  issuedAt: true,
  subtotal: true,
  discount: true,
  tax: true,
  total: true,
  amountPaid: true,
  status: true,
  notes: true,
  items: { orderBy: { sortOrder: "asc" }, select: { id: true, kind: true, description: true, quantity: true, unitPrice: true, amount: true } },
  payments: {
    orderBy: { paidAt: "desc" },
    select: {
      id: true,
      amount: true,
      method: true,
      status: true,
      reference: true,
      paidAt: true,
      reversedAt: true,
      reversalReason: true,
      receivedBy: { select: { name: true } },
      reversedBy: { select: { name: true } },
    },
  },
  patient: { select: { id: true, fullName: true, patientCode: true, mobile: true, address: true } },
  appointment: {
    select: { id: true, startsAt: true, type: true, doctor: { select: { specialization: true, user: { select: { name: true } } } } },
  },
  clinic: { select: { name: true, phone: true, email: true, addressLine: true, city: true, state: true, pincode: true, gstin: true } },
  createdBy: { select: { name: true } },
} satisfies Prisma.InvoiceSelect;

export type InvoiceDetail = Prisma.InvoiceGetPayload<{ select: typeof INVOICE_DETAIL_SELECT }>;

export async function getInvoice(actor: ActorContext, invoiceId: string): Promise<InvoiceDetail> {
  assertCan(actor, "billing.view");
  const invoice = await db.invoice.findFirst({ where: { id: invoiceId, clinicId: actor.clinicId }, select: INVOICE_DETAIL_SELECT });
  if (!invoice) throw notFound("Invoice");
  return invoice;
}

export async function getInvoiceForPdf(actor: ActorContext, invoiceId: string) {
  const invoice = await getInvoice(actor, invoiceId);
  await audit(db, actor, "invoice.pdf", "Invoice", invoice.id);
  return invoice;
}

export async function recordPayment(actor: ActorContext, raw: unknown) {
  assertCan(actor, "billing.manage");
  const input = paymentCreateSchema.parse(raw);
  const amount = rupeesToPaise(input.amountRupees);
  const exists = await db.invoice.findFirst({ where: { id: input.invoiceId, clinicId: actor.clinicId }, select: { id: true } });
  if (!exists) throw notFound("Invoice");

  let notice: string | null = null;
  const result = await db.$transaction(async (tx) => {
    // Re-read inside the transaction so two simultaneous payments cannot overpay.
    const invoice = await tx.invoice.findUniqueOrThrow({
      where: { id: input.invoiceId },
      select: { id: true, total: true, amountPaid: true, status: true, invoiceNumber: true },
    });
    if (invoice.status === "CANCELLED") throw conflict("This invoice is cancelled.");
    try {
      assertPaymentFits(invoice.total, invoice.amountPaid, amount);
    } catch (err) {
      billingError(err);
    }
    const payment = await tx.payment.create({
      data: {
        clinicId: actor.clinicId,
        invoiceId: invoice.id,
        amount,
        method: input.method,
        reference: input.reference ?? null,
        receivedById: actorUserId(actor),
        paidAt: new Date(),
      },
      select: { id: true },
    });
    const amountPaid = invoice.amountPaid + amount;
    const updated = await tx.invoice.updateMany({
      where: { id: invoice.id, amountPaid: invoice.amountPaid },
      data: { amountPaid, status: invoiceStatusFor(invoice.total, amountPaid) },
    });
    if (updated.count === 0) throw conflict("The invoice changed while saving. Please try again.");
    notice = await queuePaymentNotice(tx, payment.id);
    await audit(tx, actor, "payment.record", "Payment", payment.id, { invoiceId: invoice.id, amount, method: input.method });
    return { id: payment.id, status: invoiceStatusFor(invoice.total, amountPaid), balance: invoice.total - amountPaid };
  });
  await deliverNotifications([notice]);
  return result;
}

/** Clinic Admin only. The payment row is kept (status REVERSED) for the audit trail. */
export async function reversePayment(actor: ActorContext, raw: unknown) {
  if (actor.role !== "CLINIC_ADMIN") throw forbidden("Only the Clinic Admin can reverse a payment.");
  assertCan(actor, "payment.reverse");
  const input = paymentReverseSchema.parse(raw);
  const payment = await db.payment.findFirst({
    where: { id: input.paymentId, clinicId: actor.clinicId },
    select: { id: true, status: true, amount: true, invoiceId: true },
  });
  if (!payment) throw notFound("Payment");
  if (payment.status !== "SUCCESS") throw conflict("This payment has already been reversed.");

  return db.$transaction(async (tx) => {
    const res = await tx.payment.updateMany({
      where: { id: payment.id, status: "SUCCESS" },
      data: { status: "REVERSED", reversedAt: new Date(), reversedById: actor.userId, reversalReason: input.reason },
    });
    if (res.count === 0) throw conflict("This payment has already been reversed.");
    const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: payment.invoiceId }, select: { total: true, amountPaid: true } });
    const amountPaid = Math.max(0, invoice.amountPaid - payment.amount);
    await tx.invoice.update({
      where: { id: payment.invoiceId },
      data: { amountPaid, status: invoiceStatusFor(invoice.total, amountPaid) },
    });
    await audit(tx, actor, "payment.reverse", "Payment", payment.id, { amount: payment.amount, reason: input.reason });
    return { id: payment.id };
  });
}

export type RevenueSummary = {
  scope: "clinic" | "doctor";
  collectedToday: number;
  collectedMonth: number;
  billedToday: number;
  billedMonth: number;
  outstanding: number;
  consultationsMonth: number;
};

/**
 * Revenue from successful payments (reversals excluded).
 * Clinic Admin: whole clinic. Doctor: only invoices for their own consultations. Reception: not allowed.
 */
export async function getRevenue(actor: ActorContext): Promise<RevenueSummary> {
  let doctorFilter: Prisma.InvoiceWhereInput = {};
  let scope: RevenueSummary["scope"] = "clinic";
  if (actor.role === "DOCTOR") {
    assertCan(actor, "revenue.own.view");
    doctorFilter = { appointment: { doctorId: actor.doctorProfileId ?? "__none__" } };
    scope = "doctor";
  } else {
    assertCan(actor, "revenue.clinic.view");
  }
  const today = toDateKey();
  const monthStart = dayRange(`${today.slice(0, 8)}01`).start;
  const todayStart = dayRange(today).start;
  const invoiceBase: Prisma.InvoiceWhereInput = { clinicId: actor.clinicId, status: { not: "CANCELLED" }, ...doctorFilter };
  const paymentBase: Prisma.PaymentWhereInput = { clinicId: actor.clinicId, status: "SUCCESS", invoice: doctorFilter };

  const [cToday, cMonth, bToday, bMonth, open, consultations] = await Promise.all([
    db.payment.aggregate({ where: { ...paymentBase, paidAt: { gte: todayStart } }, _sum: { amount: true } }),
    db.payment.aggregate({ where: { ...paymentBase, paidAt: { gte: monthStart } }, _sum: { amount: true } }),
    db.invoice.aggregate({ where: { ...invoiceBase, issuedAt: { gte: todayStart } }, _sum: { total: true } }),
    db.invoice.aggregate({ where: { ...invoiceBase, issuedAt: { gte: monthStart } }, _sum: { total: true } }),
    db.invoice.aggregate({ where: { ...invoiceBase, status: { in: ["UNPAID", "PARTIALLY_PAID"] } }, _sum: { total: true, amountPaid: true } }),
    db.consultation.count({
      where: {
        clinicId: actor.clinicId,
        status: "COMPLETED",
        completedAt: { gte: monthStart },
        ...(actor.role === "DOCTOR" ? { doctorId: actor.doctorProfileId ?? "__none__" } : {}),
      },
    }),
  ]);
  return {
    scope,
    collectedToday: cToday._sum.amount ?? 0,
    collectedMonth: cMonth._sum.amount ?? 0,
    billedToday: bToday._sum.total ?? 0,
    billedMonth: bMonth._sum.total ?? 0,
    outstanding: (open._sum.total ?? 0) - (open._sum.amountPaid ?? 0),
    consultationsMonth: consultations,
  };
}
