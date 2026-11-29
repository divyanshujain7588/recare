import { computeAge, formatDate, formatDateTime } from "@/lib/time";
import { formatMobile, titleCase } from "@/lib/format";
import type { InvoiceDetail } from "@/server/services/billing";
import type { PrescriptionPdfData } from "@/server/services/prescriptions";
import { COLORS, PdfBuilder } from "./builder";

const rs = (paise: number) =>
  `Rs. ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

type ClinicHeader = {
  name: string;
  phone: string;
  email: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  gstin?: string | null;
};

function header(b: PdfBuilder, clinic: ClinicHeader, docTitle: string, docMeta: string[]) {
  b.text(clinic.name, { size: 16, bold: true, color: COLORS.primary });
  b.text(docTitle, { size: 13, bold: true, align: "right" });
  b.move(22);
  const address = [clinic.addressLine, clinic.city, clinic.state, clinic.pincode].filter(Boolean).join(", ");
  const contact = [`Phone ${formatMobile(clinic.phone)}`, clinic.email, clinic.gstin ? `GSTIN ${clinic.gstin}` : null].filter(Boolean).join("  |  ");
  const lines = [address, contact].filter(Boolean);
  const metaStart = b.y;
  for (const l of lines) {
    b.text(l, { size: 8.5, color: COLORS.muted });
    b.move(12);
  }
  const endY = b.y;
  b.y = metaStart;
  for (const m of docMeta) {
    b.text(m, { size: 8.5, color: COLORS.muted, align: "right" });
    b.move(12);
  }
  b.y = Math.min(endY, b.y) - 8;
  b.rule(COLORS.primary, 1.5);
  b.move(16);
}

export async function renderPrescriptionPdf(rx: PrescriptionPdfData): Promise<Uint8Array> {
  const b = await PdfBuilder.create(
    `Prescription ${rx.patient.patientCode} v${rx.version}`,
    `${rx.clinic.name} - Digital prescription v${rx.version}. Not valid for emergency use; in an emergency call 112.`,
  );
  header(b, rx.clinic, "Prescription", [
    `Date: ${rx.issuedAt ? formatDate(rx.issuedAt) : "-"}`,
    `Version ${rx.version}${rx.status === "SUPERSEDED" ? " (superseded)" : ""}`,
  ]);

  if (rx.status === "SUPERSEDED") {
    b.paragraph("This version has been replaced by a corrected prescription. Refer to the latest version.", { size: 9, bold: true, color: COLORS.muted });
    b.move(6);
  }

  b.label("Doctor");
  b.paragraph(rx.doctor.user.name, { size: 11, bold: true });
  b.paragraph(
    [rx.doctor.qualification, rx.doctor.specialization, rx.doctor.registrationNumber ? `Reg. No. ${rx.doctor.registrationNumber}` : null]
      .filter(Boolean)
      .join("  |  "),
    { size: 9, color: COLORS.muted },
  );
  b.move(8);

  const age = computeAge(rx.patient);
  b.label("Patient");
  b.fields(
    [
      ["Name", rx.patient.fullName],
      ["Patient ID", rx.patient.patientCode],
      ["Age / Gender", `${age != null ? `${age} yrs` : "-"} / ${titleCase(rx.patient.gender)}`],
    ],
    3,
  );

  const c = rx.consultation;
  const vitals = [
    c.bloodPressure ? `BP ${c.bloodPressure} mmHg` : null,
    c.pulse != null ? `Pulse ${c.pulse}/min` : null,
    c.temperatureC != null ? `Temp ${c.temperatureC} C` : null,
    c.weightKg != null ? `Weight ${c.weightKg} kg` : null,
  ].filter(Boolean);
  if (vitals.length) {
    b.label("Vitals");
    b.paragraph(vitals.join("   |   "), { size: 10 });
    b.move(8);
  }
  if (c.diagnosis) {
    b.label("Diagnosis");
    b.paragraph(c.diagnosis, { size: 10 });
    b.move(8);
  }

  b.label("Rx  Medicines");
  b.table(
    [
      { header: "#", width: 0.05 },
      { header: "Medicine", width: 0.27 },
      { header: "Dosage", width: 0.14 },
      { header: "Frequency", width: 0.14 },
      { header: "Duration", width: 0.1 },
      { header: "Timing / Instructions", width: 0.3 },
    ],
    rx.items.map((it, i) => [
      String(i + 1),
      it.medicineName,
      it.dosage,
      it.frequency,
      `${it.durationDays} day${it.durationDays === 1 ? "" : "s"}`,
      [it.timing, it.instructions].filter(Boolean).join(". ") || "-",
    ]),
  );
  b.move(14);

  if (rx.advice) {
    b.label("Advice");
    b.paragraph(rx.advice, { size: 10 });
    b.move(8);
  }
  if (rx.followUpDate || rx.followUpNotes) {
    b.label("Follow-up");
    b.paragraph(
      [rx.followUpDate ? formatDate(new Date(`${rx.followUpDate}T00:00:00Z`)) : null, rx.followUpNotes].filter(Boolean).join(" - "),
      { size: 10 },
    );
    b.move(8);
  }

  b.ensure(70);
  b.move(30);
  b.text(rx.doctor.user.name, { size: 10, bold: true, align: "right" });
  b.move(13);
  b.text(`Digitally issued on ${rx.issuedAt ? formatDateTime(rx.issuedAt) : "-"}`, { size: 8, color: COLORS.muted, align: "right" });
  return b.finish();
}

const METHOD = { CASH: "Cash", UPI: "UPI", CARD: "Card", ONLINE: "Online" } as const;

export async function renderInvoicePdf(inv: InvoiceDetail): Promise<Uint8Array> {
  const b = await PdfBuilder.create(`Invoice ${inv.invoiceNumber}`, `${inv.clinic.name} - Invoice ${inv.invoiceNumber}. Computer-generated bill.`);
  const statusLabel = { DRAFT: "Draft", UNPAID: "Unpaid", PARTIALLY_PAID: "Partly paid", PAID: "Paid", CANCELLED: "Cancelled" }[inv.status];
  header(b, inv.clinic, "Invoice", [inv.invoiceNumber, `Date: ${formatDate(inv.issuedAt)}`, `Status: ${statusLabel}`]);

  b.label("Billed to");
  b.fields(
    [
      ["Patient", inv.patient.fullName],
      ["Patient ID", inv.patient.patientCode],
      ["Mobile", formatMobile(inv.patient.mobile)],
    ],
    3,
  );
  if (inv.appointment) {
    b.fields(
      [
        ["Doctor", inv.appointment.doctor.user.name],
        ["Visit", formatDateTime(inv.appointment.startsAt)],
        ["Type", inv.appointment.type === "ONLINE" ? "Online consultation" : "In-person consultation"],
      ],
      3,
    );
  }
  b.move(4);
  b.table(
    [
      { header: "Description", width: 0.52 },
      { header: "Qty", width: 0.1, align: "right" },
      { header: "Rate", width: 0.19, align: "right" },
      { header: "Amount", width: 0.19, align: "right" },
    ],
    inv.items.map((it) => [it.description, String(it.quantity), rs(it.unitPrice), rs(it.amount)]),
  );
  b.move(10);
  const totals: [string, string, boolean][] = [
    ["Subtotal", rs(inv.subtotal), false],
    ...(inv.discount ? ([["Discount", `- ${rs(inv.discount)}`, false]] as [string, string, boolean][]) : []),
    ["Total", rs(inv.total), true],
    ["Paid", rs(inv.amountPaid), false],
    ["Balance due", rs(inv.total - inv.amountPaid), true],
  ];
  for (const [k, v, strong] of totals) {
    b.ensure(16);
    b.text(k, { x: b.right - 200, size: strong ? 10.5 : 9.5, bold: strong, color: strong ? COLORS.text : COLORS.muted });
    b.text(v, { size: strong ? 10.5 : 9.5, bold: strong, align: "right" });
    b.move(16);
  }

  const payments = inv.payments;
  if (payments.length) {
    b.move(10);
    b.label("Payments");
    b.table(
      [
        { header: "Date", width: 0.3 },
        { header: "Method", width: 0.15 },
        { header: "Reference", width: 0.22 },
        { header: "Status", width: 0.15 },
        { header: "Amount", width: 0.18, align: "right" },
      ],
      payments.map((p) => [formatDateTime(p.paidAt), METHOD[p.method], p.reference ?? "-", p.status === "REVERSED" ? "Reversed" : "Received", rs(p.amount)]),
    );
  }
  if (inv.notes) {
    b.move(12);
    b.label("Notes");
    b.paragraph(inv.notes, { size: 9.5 });
  }
  b.move(20);
  b.paragraph("Thank you for visiting. This is a computer-generated invoice and does not need a signature.", { size: 8.5, color: COLORS.muted });
  return b.finish();
}
