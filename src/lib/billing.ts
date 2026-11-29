import type { InvoiceStatus } from "@prisma/client";

/** Pure invoice arithmetic. All amounts are integer paise, so there is no floating-point drift. */

export type LineInput = { quantity: number; unitPrice: number };

export type InvoiceTotals = {
  lineAmounts: number[];
  subtotal: number;
  discount: number;
  total: number;
};

export class BillingError extends Error {}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function computeInvoiceTotals(lines: LineInput[], discount: number): InvoiceTotals {
  if (lines.length === 0) throw new BillingError("Add at least one line item.");
  const lineAmounts = lines.map((l) => {
    if (!Number.isInteger(l.quantity) || l.quantity < 1) throw new BillingError("Quantity must be a whole number of at least 1.");
    if (!Number.isInteger(l.unitPrice) || l.unitPrice < 0) throw new BillingError("Price cannot be negative.");
    return l.quantity * l.unitPrice;
  });
  const subtotal = lineAmounts.reduce((a, b) => a + b, 0);
  if (!Number.isInteger(discount) || discount < 0) throw new BillingError("Discount cannot be negative.");
  if (discount > subtotal) throw new BillingError("Discount cannot be more than the subtotal.");
  return { lineAmounts, subtotal, discount, total: subtotal - discount };
}

/** Invoice status from what has been paid (successful payments only). */
export function invoiceStatusFor(total: number, amountPaid: number): InvoiceStatus {
  if (amountPaid <= 0) return total === 0 ? "PAID" : "UNPAID";
  if (amountPaid >= total) return "PAID";
  return "PARTIALLY_PAID";
}

/** Validates a new payment against the outstanding balance. */
export function assertPaymentFits(total: number, amountPaid: number, amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) throw new BillingError("Payment amount must be more than zero.");
  const balance = total - amountPaid;
  if (balance <= 0) throw new BillingError("This invoice is already fully paid.");
  if (amount > balance) throw new BillingError(`Payment is more than the balance due.`);
}
