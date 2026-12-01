import type { ConversationStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { db, textContains } from "@/lib/db";
import { conflict, forbidden, notFound } from "@/lib/errors";
import { getProvider, toE164 } from "@/server/notifications/provider";
import { assertCan, audit, type ActorContext } from "./context";
import { assertFeature } from "./plan";

/**
 * Clinic WhatsApp inbox.
 * - Reception and admin see every conversation, but confidential messages (clinical questions, prescriptions,
 *   medicine reminders, doctor replies) are redacted on the server before they leave this module.
 * - A doctor sees only conversations escalated to them, in full.
 */

export const REDACTED = "🔒 Medical message. Visible only to the doctor this chat is escalated to.";

const idSchema = z.string().trim().min(1).max(64);
const replySchema = z.object({ conversationId: idSchema, body: z.string().trim().min(1, { error: "Type a message" }).max(1000) });
const escalateSchema = z.object({ conversationId: idSchema, doctorId: idSchema, note: z.string().trim().max(500).optional() });
const statusSchema = z.object({ conversationId: idSchema, action: z.enum(["resolve", "reopen"]) });
const listSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(["open", "BOT", "HANDOFF_REQUESTED", "WITH_STAFF", "ESCALATED", "RESOLVED", "all"]).optional().catch(undefined),
});

const MESSAGE_SELECT = {
  id: true,
  direction: true,
  sender: true,
  body: true,
  buttons: true,
  buttonId: true,
  attachmentType: true,
  attachmentId: true,
  confidential: true,
  status: true,
  deliveredAt: true,
  readAt: true,
  createdAt: true,
  templateName: true,
  sentBy: { select: { name: true } },
} satisfies Prisma.WhatsAppMessageSelect;

type RawMessage = Prisma.WhatsAppMessageGetPayload<{ select: typeof MESSAGE_SELECT }>;
export type InboxMessage = Omit<RawMessage, "buttons"> & { buttons: { id: string; title: string }[]; redacted: boolean };

/** Staff view of a message: confidential content and prescription documents are removed. */
function forStaff(m: RawMessage): InboxMessage {
  const hide = m.confidential || m.attachmentType === "PRESCRIPTION";
  return {
    ...m,
    body: hide ? REDACTED : m.body,
    buttons: hide ? [] : parseButtons(m.buttons),
    attachmentId: hide ? null : m.attachmentId,
    attachmentType: hide ? null : m.attachmentType,
    redacted: hide,
  };
}

function forDoctor(m: RawMessage): InboxMessage {
  return { ...m, buttons: parseButtons(m.buttons), redacted: false };
}

export function parseButtons(raw: string | null): { id: string; title: string }[] {
  if (!raw) return [];
  try {
    return JSON.parse(raw) as { id: string; title: string }[];
  } catch {
    return [];
  }
}

const OPEN: ConversationStatus[] = ["HANDOFF_REQUESTED", "WITH_STAFF", "ESCALATED"];

export async function listConversations(actor: ActorContext, raw: z.input<typeof listSchema> = {}) {
  assertCan(actor, "inbox.view");
  const f = listSchema.parse(raw);
  const where: Prisma.WhatsAppConversationWhereInput = { clinicId: actor.clinicId };
  if (!f.status || f.status === "open") where.status = { in: OPEN };
  else if (f.status !== "all") where.status = f.status;
  if (f.q) {
    where.OR = [
      { waPhone: { contains: f.q.replace(/\s/g, "") } },
      { patient: { fullName: textContains(f.q) } },
      { patient: { patientCode: { contains: f.q.toUpperCase() } } },
    ];
  }
  const rows = await db.whatsAppConversation.findMany({
    where,
    select: {
      id: true,
      status: true,
      waPhone: true,
      clinicalTopic: true,
      lastMessageAt: true,
      staffLastReadAt: true,
      patient: { select: { id: true, fullName: true, patientCode: true, whatsappConsent: true } },
      escalatedTo: { select: { user: { select: { name: true } } } },
      messages: { select: MESSAGE_SELECT, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
    },
    orderBy: { lastMessageAt: "desc" },
    take: 100,
  });
  const unread = await unreadCounts(rows.map((r) => ({ id: r.id, since: r.staffLastReadAt })));
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    waPhone: r.waPhone,
    clinicalTopic: r.clinicalTopic,
    lastMessageAt: r.lastMessageAt,
    patient: r.patient,
    escalatedTo: r.escalatedTo?.user.name ?? null,
    lastMessage: r.messages[0] ? forStaff(r.messages[0]) : null,
    unread: unread.get(r.id) ?? 0,
  }));
}

async function unreadCounts(rows: { id: string; since: Date | null }[]) {
  const map = new Map<string, number>();
  for (const r of rows) {
    const n = await db.whatsAppMessage.count({
      where: { conversationId: r.id, direction: "INBOUND", ...(r.since ? { createdAt: { gt: r.since } } : {}) },
    });
    map.set(r.id, n);
  }
  return map;
}

/** Total unread inbound messages in open conversations, for the sidebar badge. */
export async function inboxUnreadTotal(actor: ActorContext) {
  assertCan(actor, "inbox.view");
  const convs = await db.whatsAppConversation.findMany({
    where: { clinicId: actor.clinicId, status: { in: ["HANDOFF_REQUESTED", "WITH_STAFF"] } },
    select: { id: true, staffLastReadAt: true },
  });
  const counts = await unreadCounts(convs.map((c) => ({ id: c.id, since: c.staffLastReadAt })));
  return [...counts.values()].reduce((a, b) => a + b, 0);
}

export async function getConversationForStaff(actor: ActorContext, conversationId: string) {
  assertCan(actor, "inbox.view");
  const conv = await db.whatsAppConversation.findFirst({
    where: { id: conversationId, clinicId: actor.clinicId },
    select: {
      id: true,
      status: true,
      waPhone: true,
      clinicalTopic: true,
      escalatedAt: true,
      patient: { select: { id: true, fullName: true, patientCode: true, mobile: true, whatsappConsent: true, whatsappOptOutAt: true } },
      escalatedTo: { select: { id: true, user: { select: { name: true } } } },
      messages: { select: MESSAGE_SELECT, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 300 },
    },
  });
  if (!conv) throw notFound("Conversation");
  await db.whatsAppConversation.update({ where: { id: conv.id }, data: { staffLastReadAt: new Date() } });
  return { ...conv, messages: conv.messages.map(forStaff) };
}

async function sendAs(
  actor: ActorContext,
  conv: { id: string; patientId: string | null; clinicId: string },
  body: string,
  as: "STAFF" | "DOCTOR",
) {
  if (!conv.patientId) throw conflict("This chat is not linked to a patient.");
  const patient = await db.patient.findUniqueOrThrow({ where: { id: conv.patientId }, select: { mobile: true, whatsappConsent: true, whatsappOptOutAt: true } });
  if (patient.whatsappOptOutAt && !patient.whatsappConsent) throw conflict("The patient replied STOP. You cannot message them until they reply START.");
  await getProvider().send({
    clinicId: conv.clinicId,
    patientId: conv.patientId,
    to: toE164(patient.mobile),
    body,
    sender: as,
    sentById: actor.userId,
    confidential: as === "DOCTOR",
  });
}

export async function replyAsStaff(actor: ActorContext, raw: unknown) {
  assertCan(actor, "inbox.reply");
  const input = replySchema.parse(raw);
  const conv = await db.whatsAppConversation.findFirst({
    where: { id: input.conversationId, clinicId: actor.clinicId },
    select: { id: true, patientId: true, clinicId: true, status: true },
  });
  if (!conv) throw notFound("Conversation");
  await sendAs(actor, conv, input.body, "STAFF");
  await db.whatsAppConversation.update({
    where: { id: conv.id },
    data: {
      // A reply takes over from the bot; an escalated chat stays with the doctor.
      status: conv.status === "ESCALATED" ? "ESCALATED" : "WITH_STAFF",
      assignedToId: actor.userId,
      staffLastReadAt: new Date(),
      resolvedAt: null,
    },
  });
  await audit(db, actor, "inbox.reply", "WhatsAppConversation", conv.id);
  return { id: conv.id };
}

export async function setConversationStatus(actor: ActorContext, raw: unknown) {
  assertCan(actor, "inbox.reply");
  const input = statusSchema.parse(raw);
  const conv = await db.whatsAppConversation.findFirst({
    where: { id: input.conversationId, clinicId: actor.clinicId },
    select: { id: true, patientId: true, clinicId: true },
  });
  if (!conv) throw notFound("Conversation");
  if (input.action === "resolve") {
    await db.whatsAppConversation.update({
      where: { id: conv.id },
      data: { status: "RESOLVED", resolvedAt: new Date(), clinicalTopic: false, botState: null, staffLastReadAt: new Date() },
    });
    if (conv.patientId) {
      await getProvider().send({
        clinicId: conv.clinicId,
        patientId: conv.patientId,
        to: "",
        body: "This chat has been closed by the clinic. Reply MENU anytime for more options.",
        sender: "SYSTEM",
        buttons: [{ id: "menu", title: "Main menu" }],
      });
    }
  } else {
    await db.whatsAppConversation.update({ where: { id: conv.id }, data: { status: "WITH_STAFF", resolvedAt: null } });
  }
  await audit(db, actor, `inbox.${input.action}`, "WhatsAppConversation", conv.id);
  return { id: conv.id };
}

/** Routes a clinical question to one doctor. Only that doctor can then read the confidential messages. */
export async function escalateToDoctor(actor: ActorContext, raw: unknown) {
  assertCan(actor, "inbox.reply");
  await assertFeature(actor.clinicId, "doctorEscalation");
  const input = escalateSchema.parse(raw);
  const [conv, doctor] = await Promise.all([
    db.whatsAppConversation.findFirst({ where: { id: input.conversationId, clinicId: actor.clinicId }, select: { id: true, patientId: true, clinicId: true } }),
    db.doctorProfile.findFirst({
      where: { id: input.doctorId, clinicId: actor.clinicId, user: { isActive: true } },
      select: { id: true, user: { select: { name: true } } },
    }),
  ]);
  if (!conv) throw notFound("Conversation");
  if (!doctor) throw notFound("Doctor");
  await db.whatsAppConversation.update({
    where: { id: conv.id },
    data: { status: "ESCALATED", escalatedToId: doctor.id, escalatedAt: new Date(), clinicalTopic: true, resolvedAt: null, doctorLastReadAt: null },
  });
  if (conv.patientId) {
    await getProvider().send({
      clinicId: conv.clinicId,
      patientId: conv.patientId,
      to: "",
      body: `Your question has been shared with ${doctor.user.name}. The doctor will reply in this chat. In an emergency, call 112.`,
      sender: "SYSTEM",
    });
  }
  await audit(db, actor, "inbox.escalate", "WhatsAppConversation", conv.id, { doctorId: doctor.id, note: input.note ?? null });
  return { id: conv.id };
}

// ─── doctor side ────────────────────────────────────────────────────────

export async function listDoctorEscalations(actor: ActorContext) {
  assertCan(actor, "clinicalInbox.view");
  const rows = await db.whatsAppConversation.findMany({
    where: { clinicId: actor.clinicId, escalatedToId: actor.doctorProfileId ?? "__none__" },
    select: {
      id: true,
      status: true,
      escalatedAt: true,
      lastMessageAt: true,
      doctorLastReadAt: true,
      patient: { select: { id: true, fullName: true, patientCode: true } },
      messages: { select: MESSAGE_SELECT, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
    },
    orderBy: { lastMessageAt: "desc" },
  });
  const out = [];
  for (const r of rows) {
    const unread = await db.whatsAppMessage.count({
      where: { conversationId: r.id, direction: "INBOUND", ...(r.doctorLastReadAt ? { createdAt: { gt: r.doctorLastReadAt } } : {}) },
    });
    out.push({ ...r, lastMessage: r.messages[0] ? forDoctor(r.messages[0]) : null, unread: r.status === "ESCALATED" ? unread : 0 });
  }
  return out;
}

async function ownEscalation(actor: ActorContext, conversationId: string) {
  assertCan(actor, "clinicalInbox.view");
  const conv = await db.whatsAppConversation.findFirst({
    where: { id: conversationId, clinicId: actor.clinicId },
    select: { id: true, patientId: true, clinicId: true, escalatedToId: true, status: true },
  });
  if (!conv) throw notFound("Conversation");
  if (!conv.escalatedToId || conv.escalatedToId !== actor.doctorProfileId) throw forbidden("This chat has not been escalated to you.");
  return conv;
}

export async function getEscalationForDoctor(actor: ActorContext, conversationId: string) {
  await ownEscalation(actor, conversationId);
  const conv = await db.whatsAppConversation.findUniqueOrThrow({
    where: { id: conversationId },
    select: {
      id: true,
      status: true,
      escalatedAt: true,
      patient: { select: { id: true, fullName: true, patientCode: true, mobile: true } },
      messages: { select: MESSAGE_SELECT, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 300 },
    },
  });
  await db.whatsAppConversation.update({ where: { id: conversationId }, data: { doctorLastReadAt: new Date() } });
  await audit(db, actor, "clinicalChat.view", "WhatsAppConversation", conversationId);
  return { ...conv, messages: conv.messages.map(forDoctor) };
}

export async function replyAsDoctor(actor: ActorContext, raw: unknown) {
  const input = replySchema.parse(raw);
  const conv = await ownEscalation(actor, input.conversationId);
  if (conv.status !== "ESCALATED") throw conflict("This question is closed.");
  await sendAs(actor, conv, input.body, "DOCTOR");
  await db.whatsAppConversation.update({ where: { id: conv.id }, data: { doctorLastReadAt: new Date() } });
  await audit(db, actor, "clinicalChat.reply", "WhatsAppConversation", conv.id);
  return { id: conv.id };
}

export async function closeEscalation(actor: ActorContext, raw: unknown) {
  const input = z.object({ conversationId: idSchema }).parse(raw);
  const conv = await ownEscalation(actor, input.conversationId);
  await db.whatsAppConversation.update({
    where: { id: conv.id },
    data: { status: "RESOLVED", resolvedAt: new Date(), clinicalTopic: false, botState: null },
  });
  if (conv.patientId) {
    await getProvider().send({
      clinicId: conv.clinicId,
      patientId: conv.patientId,
      to: "",
      body: "Your doctor has closed this question. Reply MENU anytime for more options.",
      sender: "SYSTEM",
      buttons: [{ id: "menu", title: "Main menu" }],
    });
  }
  await audit(db, actor, "clinicalChat.close", "WhatsAppConversation", conv.id);
  return { id: conv.id };
}
