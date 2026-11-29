import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { PRESCRIPTION_PDF_SELECT } from "@/server/services/prescriptions";
import { INVOICE_DETAIL_SELECT } from "@/server/services/billing";
import { renderInvoicePdf, renderPrescriptionPdf } from "@/server/pdf/documents";
import { parseButtons } from "@/server/services/inbox";

/**
 * WhatsApp patient simulator (internal demo tool).
 * - Only available when DEMO_MODE=true, and only for clinics marked isDemo.
 * - The simulated patient is held in a signed cookie, never taken from the request body, so a document
 *   can only be opened from that patient's own chat.
 */

export const SIM_COOKIE = "demo_wa_patient";

export const isDemoMode = () => process.env.DEMO_MODE === "true";

// Signing key: AUTH_SECRET when set, otherwise a per-process random key (sim selection resets on restart).
const secret = process.env.AUTH_SECRET || randomBytes(32).toString("hex");
const sign = (value: string) => createHmac("sha256", secret).update(`sim:${value}`).digest("base64url");

export async function setSimPatientCookie(patientId: string) {
  const jar = await cookies();
  jar.set(SIM_COOKIE, `${patientId}.${sign(patientId)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 8 * 3600,
  });
}

/** The simulated patient, verified: signed cookie + patient belongs to a demo clinic. */
export async function getSimPatient() {
  if (!isDemoMode()) return null;
  const raw = (await cookies()).get(SIM_COOKIE)?.value;
  if (!raw) return null;
  const [id, sig] = raw.split(".");
  if (!id || !sig) return null;
  const expected = sign(id);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return db.patient.findFirst({
    where: { id, clinic: { isDemo: true } },
    select: {
      id: true,
      clinicId: true,
      fullName: true,
      patientCode: true,
      mobile: true,
      whatsappConsent: true,
      whatsappOptOutAt: true,
      clinic: { select: { name: true } },
    },
  });
}

export async function listDemoPatients() {
  if (!isDemoMode()) return [];
  return db.patient.findMany({
    where: { clinic: { isDemo: true } },
    select: { id: true, fullName: true, patientCode: true, mobile: true, whatsappConsent: true, whatsappOptOutAt: true },
    orderBy: { fullName: "asc" },
  });
}

/**
 * The patient's own chat. Showing it on the "phone" advances outbound messages
 * SENT -> DELIVERED, and DELIVERED -> READ on the next refresh (simulated receipts).
 */
export async function getSimChat(patientId: string, clinicId: string) {
  const conv = await db.whatsAppConversation.findFirst({
    where: { clinicId, patientId },
    select: { id: true, status: true },
  });
  if (!conv) return { status: "BOT" as const, messages: [] };
  const now = new Date();
  await db.whatsAppMessage.updateMany({
    where: { conversationId: conv.id, direction: "OUTBOUND", status: "DELIVERED", deliveredAt: { lt: new Date(now.getTime() - 1500) } },
    data: { status: "READ", readAt: now },
  });
  await db.whatsAppMessage.updateMany({
    where: { conversationId: conv.id, direction: "OUTBOUND", status: "SENT" },
    data: { status: "DELIVERED", deliveredAt: now },
  });
  const messages = await db.whatsAppMessage.findMany({
    where: { conversationId: conv.id },
    select: {
      id: true,
      direction: true,
      sender: true,
      body: true,
      buttons: true,
      attachmentType: true,
      attachmentId: true,
      status: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 300,
  });
  return {
    status: conv.status,
    messages: messages.map((m) => ({ ...m, buttons: parseButtons(m.buttons), hasAttachment: !!m.attachmentType })),
  };
}

/** PDF for a document message, only if the message is in this patient's own conversation. */
export async function getSimDocument(patientId: string, messageId: string) {
  const msg = await db.whatsAppMessage.findFirst({
    where: { id: messageId, conversation: { patientId, clinic: { isDemo: true } } },
    select: { attachmentType: true, attachmentId: true, conversation: { select: { patientId: true } } },
  });
  if (!msg || !msg.attachmentType || !msg.attachmentId) return null;
  if (msg.attachmentType === "PRESCRIPTION") {
    const rx = await db.prescription.findFirst({
      where: { id: msg.attachmentId, patientId, status: { in: ["ISSUED", "SUPERSEDED"] } },
      select: PRESCRIPTION_PDF_SELECT,
    });
    if (!rx) return null;
    return { filename: `prescription-${rx.patient.patientCode}-v${rx.version}.pdf`, bytes: await renderPrescriptionPdf(rx) };
  }
  const inv = await db.invoice.findFirst({ where: { id: msg.attachmentId, patientId }, select: INVOICE_DETAIL_SELECT });
  if (!inv) return null;
  return { filename: `${inv.invoiceNumber}.pdf`, bytes: await renderInvoicePdf(inv) };
}
