import type { AttachmentType, MessageSender, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Button } from "./templates";

type Client = Prisma.TransactionClient | typeof db;

export type OutboundMessage = {
  clinicId: string;
  patientId: string;
  to: string; // E.164 phone number
  body: string;
  buttons?: Button[];
  attachment?: { type: AttachmentType; id: string } | null;
  confidential?: boolean;
  templateName?: string | null;
  sender?: MessageSender;
  sentById?: string | null;
  notificationId?: string | null;
};

export type SendResult = { providerMessageId: string };

/**
 * A WhatsApp transport. The rest of the app only talks to this interface,
 * so a real provider can be added later without touching business logic.
 */
export interface WhatsAppProvider {
  readonly name: string;
  send(message: OutboundMessage, client?: Client): Promise<SendResult>;
}

export const toE164 = (mobile: string) => `+91${mobile}`;

/** Finds or creates the WhatsApp conversation for a patient. */
export async function ensureConversation(client: Client, clinicId: string, patientId: string) {
  const patient = await client.patient.findFirstOrThrow({ where: { id: patientId, clinicId }, select: { id: true, mobile: true } });
  const waPhone = toE164(patient.mobile);
  return client.whatsAppConversation.upsert({
    where: { clinicId_waPhone: { clinicId, waPhone } },
    update: { patientId: patient.id },
    create: { clinicId, patientId: patient.id, waPhone },
  });
}

/**
 * Default provider. Nothing leaves the server: each message is written to the shared database as an
 * outbound WhatsApp message (status SENT). The /demo/whatsapp simulator acts as the patient's phone
 * and marks messages DELIVERED and READ when it displays them.
 */
export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly name = "mock";

  async send(m: OutboundMessage, client: Client = db): Promise<SendResult> {
    const conversation = await ensureConversation(client, m.clinicId, m.patientId);
    const now = new Date();
    const msg = await client.whatsAppMessage.create({
      data: {
        clinicId: m.clinicId,
        conversationId: conversation.id,
        direction: "OUTBOUND",
        sender: m.sender ?? "SYSTEM",
        body: m.body,
        buttons: m.buttons?.length ? JSON.stringify(m.buttons) : null,
        attachmentType: m.attachment?.type ?? null,
        attachmentId: m.attachment?.id ?? null,
        confidential: !!m.confidential,
        templateName: m.templateName ?? null,
        status: "SENT",
        sentById: m.sentById ?? null,
        notificationId: m.notificationId ?? null,
        createdAt: now,
      },
      select: { id: true },
    });
    await client.whatsAppConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now } });
    return { providerMessageId: `mock-${msg.id}` };
  }
}

/**
 * Placeholder for the Meta WhatsApp Cloud API. Not used and not configured in this MVP.
 * To integrate: send approved templates via POST /{phone-number-id}/messages with a system-user token,
 * map webhook delivery receipts to WhatsAppMessage.status, and keep writing the message row locally.
 */
export class MetaCloudApiProvider implements WhatsAppProvider {
  readonly name = "meta-cloud-api";
  async send(): Promise<SendResult> {
    throw new Error("Meta WhatsApp Cloud API is not configured in this MVP. Set WHATSAPP_PROVIDER=mock.");
  }
}

let provider: WhatsAppProvider | undefined;

export function getProvider(): WhatsAppProvider {
  if (!provider) {
    // Only the mock provider is enabled. Any other value falls back to mock so nothing is sent externally.
    provider = process.env.WHATSAPP_PROVIDER === "meta-cloud-api" ? new MetaCloudApiProvider() : new MockWhatsAppProvider();
  }
  return provider;
}

/** Test hook. */
export function setProvider(p: WhatsAppProvider | undefined) {
  provider = p;
}
