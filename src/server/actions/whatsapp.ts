"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requireActor } from "@/lib/auth/session";
import { handleInbound } from "@/server/whatsapp/bot";
import { getSimChat, getSimPatient, isDemoMode, setSimPatientCookie } from "@/server/whatsapp/simulator";
import * as inbox from "@/server/services/inbox";
import { processQueue, runScheduledReminders } from "@/server/notifications/service";
import { assertCan, audit } from "@/server/services/context";
import { assertFeature } from "@/server/services/plan";
import { toResult } from "./result";

// ─── Patient simulator (demo mode only) ─────────────────────────────────

function requireDemo() {
  if (!isDemoMode()) throw new AppError("FORBIDDEN", "The WhatsApp simulator is only available in demo mode.");
}

export async function simSelectPatientAction(patientId: unknown) {
  return toResult(async () => {
    requireDemo();
    const id = z.string().min(1).max(64).parse(patientId);
    const patient = await db.patient.findFirst({ where: { id, clinic: { isDemo: true } }, select: { id: true } });
    if (!patient) throw new AppError("NOT_FOUND", "Demo patient not found.");
    await setSimPatientCookie(patient.id);
    return { id: patient.id };
  });
}

const inboundSchema = z.object({
  text: z.string().trim().max(1000).optional(),
  buttonId: z.string().trim().max(200).optional(),
  buttonTitle: z.string().trim().max(200).optional(),
});

export async function simSendAction(input: unknown) {
  return toResult(async () => {
    requireDemo();
    const patient = await getSimPatient();
    if (!patient) throw new AppError("UNAUTHENTICATED", "Choose a demo patient first.");
    const msg = inboundSchema.parse(input);
    if (!msg.text && !msg.buttonId) throw new AppError("VALIDATION", "Type a message.");
    await handleInbound(patient.clinicId, patient.id, msg);
    // Bookings and chats made here appear in the clinic and doctor panels on their next refresh.
    revalidatePath("/clinic", "layout");
    revalidatePath("/doctor", "layout");
    return getSimChat(patient.id, patient.clinicId);
  });
}

export async function simSyncAction() {
  return toResult(async () => {
    requireDemo();
    const patient = await getSimPatient();
    if (!patient) return null;
    const fresh = await db.patient.findUniqueOrThrow({ where: { id: patient.id }, select: { whatsappConsent: true, whatsappOptOutAt: true } });
    return { chat: await getSimChat(patient.id, patient.clinicId), consent: fresh };
  });
}

// ─── Clinic inbox ───────────────────────────────────────────────────────

export async function inboxReplyAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("inbox.reply");
    const res = await inbox.replyAsStaff(actor, input);
    revalidatePath("/clinic/inbox");
    return res;
  });
}

export async function inboxStatusAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("inbox.reply");
    const res = await inbox.setConversationStatus(actor, input);
    revalidatePath("/clinic/inbox");
    return res;
  }, "Conversation updated");
}

export async function inboxEscalateAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("inbox.reply");
    const res = await inbox.escalateToDoctor(actor, input);
    revalidatePath("/clinic/inbox");
    revalidatePath("/doctor", "layout");
    return res;
  }, "Escalated to the doctor");
}

// ─── Doctor: escalated clinical questions ───────────────────────────────

export async function doctorChatReplyAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("clinicalInbox.view");
    const res = await inbox.replyAsDoctor(actor, input);
    revalidatePath("/doctor/messages");
    return res;
  });
}

export async function doctorChatCloseAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("clinicalInbox.view");
    const res = await inbox.closeEscalation(actor, input);
    revalidatePath("/doctor/messages");
    revalidatePath("/clinic/inbox");
    return res;
  }, "Question closed");
}

// ─── Notifications (Clinic Admin) ───────────────────────────────────────

const settingsSchema = z.object({
  notifyAppointments: z.boolean(),
  notifyPrescriptions: z.boolean(),
  notifyBilling: z.boolean(),
  appointmentReminders: z.boolean(),
  reminderHoursBefore: z.coerce.number().int().min(1, { error: "At least 1 hour" }).max(168, { error: "At most 168 hours" }),
  medicineReminders: z.boolean(),
  followUpReminders: z.boolean(),
  feedbackRequests: z.boolean(),
  emergencyMessage: z.string().trim().min(20, { error: "Keep a clear emergency message" }).max(300),
});

export async function updateNotificationSettingsAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("notifications.manage");
    await assertFeature(actor.clinicId, "notificationSettings");
    const data = settingsSchema.parse(input);
    if (!/112/.test(data.emergencyMessage)) {
      throw new AppError("VALIDATION", "Please fix the highlighted fields.", { emergencyMessage: "The emergency message must mention 112" });
    }
    await db.clinic.update({ where: { id: actor.clinicId }, data });
    await audit(db, actor, "notifications.settings", "Clinic", actor.clinicId);
    revalidatePath("/clinic/notifications");
    return null;
  }, "Notification settings saved");
}

/**
 * Demo control: runs the reminder check now. `lookaheadHours` treats appointments and follow-ups within that
 * window as due, so a demo does not have to wait for real dates. Only queues each reminder once.
 */
export async function runRemindersAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("notifications.manage");
    assertCan(actor, "notifications.manage");
    const { lookaheadHours } = z.object({ lookaheadHours: z.coerce.number().int().min(0).max(24 * 30) }).parse(input);
    const res = await runScheduledReminders(actor.clinicId, { lookaheadHours });
    await audit(db, actor, "notifications.runReminders", "Clinic", actor.clinicId, { lookaheadHours, ...res });
    revalidatePath("/clinic/notifications");
    return res;
  });
}

export async function processQueueAction() {
  return toResult(async () => {
    const actor = await requireActor("notifications.manage");
    const res = await processQueue(actor.clinicId);
    revalidatePath("/clinic/notifications");
    return res;
  });
}
