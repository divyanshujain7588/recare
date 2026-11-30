import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { assertPaymentFits, BillingError, computeInvoiceTotals, invoiceStatusFor, rupeesToPaise } from "@/lib/billing";
import { createInvoice, getInvoice, getRevenue, listInvoices, recordPayment, reversePayment } from "@/server/services/billing";
import { renderInvoicePdf } from "@/server/pdf/documents";
import { completedVisit, expectAppError, makeClinic, makePatient, resetDb, startVisit } from "./helpers";

describe("billing calculations (pure)", () => {
  it("adds line items and applies the discount in paise", () => {
    const t = computeInvoiceTotals(
      [
        { quantity: 1, unitPrice: 50000 },
        { quantity: 2, unitPrice: 12550 },
      ],
      5000,
    );
    expect(t.lineAmounts).toEqual([50000, 25100]);
    expect(t.subtotal).toBe(75100);
    expect(t.total).toBe(70100);
  });

  it("converts rupees with decimals exactly", () => {
    expect(rupeesToPaise(125.5)).toBe(12550);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
  });

  it("rejects bad input", () => {
    expect(() => computeInvoiceTotals([], 0)).toThrow(BillingError);
    expect(() => computeInvoiceTotals([{ quantity: 1, unitPrice: 100 }], 200)).toThrow(/Discount/);
    expect(() => computeInvoiceTotals([{ quantity: 0, unitPrice: 100 }], 0)).toThrow(/Quantity/);
    expect(() => computeInvoiceTotals([{ quantity: 1, unitPrice: -1 }], 0)).toThrow(/negative/);
  });

  it("derives the invoice status from payments", () => {
    expect(invoiceStatusFor(1000, 0)).toBe("UNPAID");
    expect(invoiceStatusFor(1000, 400)).toBe("PARTIALLY_PAID");
    expect(invoiceStatusFor(1000, 1000)).toBe("PAID");
    expect(invoiceStatusFor(0, 0)).toBe("PAID");
  });

  it("blocks overpayment", () => {
    expect(() => assertPaymentFits(1000, 600, 500)).toThrow(/balance/);
    expect(() => assertPaymentFits(1000, 1000, 1)).toThrow(/fully paid/);
    expect(() => assertPaymentFits(1000, 0, 0)).toThrow();
    expect(() => assertPaymentFits(1000, 600, 400)).not.toThrow();
  });
});

describe("invoices and payments", () => {
  let a: Awaited<ReturnType<typeof makeClinic>>;
  let b: Awaited<ReturnType<typeof makeClinic>>;
  let appointmentId: string;

  const items = [
    { kind: "CONSULTATION", description: "Consultation", quantity: 1, unitPriceRupees: 500 },
    { kind: "PROCEDURE", description: "Dressing", quantity: 2, unitPriceRupees: 125.5 },
  ];

  beforeEach(async () => {
    await resetDb();
    a = await makeClinic("A");
    b = await makeClinic("B");
    const p = await makePatient(a.clinic.id);
    // These tests build bills by hand, so this doctor has no fee and no bill is made automatically.
    await db.doctorProfile.update({ where: { id: a.doctor.id }, data: { consultationFee: 0 } });
    appointmentId = await completedVisit(a, p.id);
  });

  it("makes the bill automatically when the doctor completes the visit", async () => {
    await db.doctorProfile.update({ where: { id: a.doctor.id }, data: { consultationFee: 60000 } });
    const p = await makePatient(a.clinic.id, "Auto Bill");
    const visit = await completedVisit(a, p.id);
    const inv = await db.invoice.findUniqueOrThrow({ where: { appointmentId: visit }, include: { items: true } });
    expect(inv).toMatchObject({ total: 60000, amountPaid: 0, status: "UNPAID" });
    expect(inv.items).toHaveLength(1);
    expect(inv.items[0]).toMatchObject({ kind: "CONSULTATION", unitPrice: 60000 });
    // The patient gets the bill on WhatsApp, and reception cannot bill the same visit twice.
    expect(await db.notification.count({ where: { patientId: p.id, type: "INVOICE" } })).toBe(1);
    await expectAppError(createInvoice(a.asReceptionist, { appointmentId: visit, items }), "CONFLICT");
    // A visit by a doctor with no fee is left for reception to bill.
    expect(await db.invoice.findUnique({ where: { appointmentId } })).toBeNull();
  });

  it("creates an invoice with correct totals and a sequential number", async () => {
    const inv = await createInvoice(a.asReceptionist, { appointmentId, items, discountRupees: 51 });
    expect(inv.invoiceNumber).toMatch(/-000001$/);
    const detail = await getInvoice(a.asReceptionist, inv.id);
    expect(detail.subtotal).toBe(75100);
    expect(detail.discount).toBe(5100);
    expect(detail.total).toBe(70000);
    expect(detail.status).toBe("UNPAID");
    expect(detail.items.map((i) => i.amount)).toEqual([50000, 25100]);
  });

  it("prevents a second invoice for the same consultation", async () => {
    await createInvoice(a.asReceptionist, { appointmentId, items });
    await expectAppError(createInvoice(a.asAdmin, { appointmentId, items }), "CONFLICT");
    const results = await Promise.allSettled([createInvoice(a.asReceptionist, { appointmentId, items })]);
    expect(results[0]!.status).toBe("rejected");
    expect(await db.invoice.count()).toBe(1);
  });

  it("only bills completed consultations", async () => {
    const p2 = await makePatient(a.clinic.id, "Second");
    await db.appointment.updateMany({ where: { status: "IN_CONSULTATION" }, data: {} });
    const inProgress = await startVisit(a, p2.id);
    await expectAppError(createInvoice(a.asReceptionist, { appointmentId: inProgress, items }), "CONFLICT");
  });

  it("records partial and full payments, and blocks overpayment", async () => {
    const inv = await createInvoice(a.asReceptionist, { appointmentId, items: [items[0]!] });
    const first = await recordPayment(a.asReceptionist, { invoiceId: inv.id, amountRupees: 200, method: "CASH" });
    expect(first.status).toBe("PARTIALLY_PAID");
    expect(first.balance).toBe(30000);
    await expectAppError(recordPayment(a.asReceptionist, { invoiceId: inv.id, amountRupees: 301, method: "UPI" }), "VALIDATION");
    const second = await recordPayment(a.asReceptionist, { invoiceId: inv.id, amountRupees: 300, method: "UPI", reference: "UPI123" });
    expect(second.status).toBe("PAID");
    await expectAppError(recordPayment(a.asReceptionist, { invoiceId: inv.id, amountRupees: 1, method: "CARD" }), "VALIDATION");
  });

  it("lets only the Clinic Admin reverse a payment, and recomputes the balance", async () => {
    const inv = await createInvoice(a.asReceptionist, { appointmentId, items: [items[0]!] });
    const pay = await recordPayment(a.asReceptionist, { invoiceId: inv.id, amountRupees: 500, method: "CASH" });
    await expectAppError(reversePayment(a.asReceptionist, { paymentId: pay.id, reason: "Wrong patient" }), "FORBIDDEN");
    await expectAppError(reversePayment(a.asDoctor, { paymentId: pay.id, reason: "Wrong patient" }), "FORBIDDEN");
    await expectAppError(reversePayment(b.asAdmin, { paymentId: pay.id, reason: "Wrong patient" }), "NOT_FOUND");
    await reversePayment(a.asAdmin, { paymentId: pay.id, reason: "Wrong patient" });
    const detail = await getInvoice(a.asAdmin, inv.id);
    expect(detail.status).toBe("UNPAID");
    expect(detail.amountPaid).toBe(0);
    expect(detail.payments[0]!.status).toBe("REVERSED");
    await expectAppError(reversePayment(a.asAdmin, { paymentId: pay.id, reason: "Again" }), "CONFLICT");
  });

  it("keeps doctors out of billing and limits revenue by role", async () => {
    const inv = await createInvoice(a.asReceptionist, { appointmentId, items: [items[0]!] });
    await recordPayment(a.asReceptionist, { invoiceId: inv.id, amountRupees: 500, method: "CASH" });
    await expectAppError(getInvoice(a.asDoctor, inv.id), "FORBIDDEN");
    await expectAppError(createInvoice(a.asDoctor, { appointmentId, items }), "FORBIDDEN");
    await expectAppError(getRevenue(a.asReceptionist), "FORBIDDEN");

    const clinic = await getRevenue(a.asAdmin);
    expect(clinic.scope).toBe("clinic");
    expect(clinic.collectedToday).toBe(50000);

    const own = await getRevenue(a.asDoctor);
    expect(own.scope).toBe("doctor");
    expect(own.collectedToday).toBe(50000);

    // A second doctor in the same clinic sees none of it.
    const other = await db.user.create({ data: { clinicId: a.clinic.id, role: "DOCTOR", name: "Dr. Two", email: `two-${Date.now()}@test.local`, passwordHash: "x" } });
    const otherProfile = await db.doctorProfile.create({ data: { userId: other.id, clinicId: a.clinic.id, specialization: "ENT" } });
    const theirs = await getRevenue({ userId: other.id, clinicId: a.clinic.id, role: "DOCTOR", doctorProfileId: otherProfile.id });
    expect(theirs.collectedToday).toBe(0);
  });

  it("isolates invoices between clinics", async () => {
    const inv = await createInvoice(a.asReceptionist, { appointmentId, items });
    await expectAppError(getInvoice(b.asAdmin, inv.id), "NOT_FOUND");
    expect((await listInvoices(b.asAdmin, {})).rows).toHaveLength(0);
    await expectAppError(createInvoice(b.asReceptionist, { appointmentId, items }), "NOT_FOUND");
  });

  it("searches, filters and renders an invoice PDF", async () => {
    const inv = await createInvoice(a.asReceptionist, { appointmentId, items });
    expect((await listInvoices(a.asAdmin, { status: "PAID" })).rows).toHaveLength(0);
    expect((await listInvoices(a.asAdmin, { status: "UNPAID" })).rows).toHaveLength(1);
    expect((await listInvoices(a.asAdmin, { q: "Test Patient" })).rows).toHaveLength(1);
    expect((await listInvoices(a.asAdmin, { q: inv.invoiceNumber.toLowerCase() })).rows).toHaveLength(1);
    const pdf = await renderInvoicePdf(await getInvoice(a.asAdmin, inv.id));
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
  });
});
