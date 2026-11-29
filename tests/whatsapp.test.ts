import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { handleInbound } from "@/server/whatsapp/bot";
import { getSimDocument } from "@/server/whatsapp/simulator";
import { createAppointment, listAppointments } from "@/server/services/appointments";
import { enqueue, runScheduledReminders } from "@/server/notifications/service";
import { completeConsultation } from "@/server/services/consultations";
import { issuePrescription, savePrescriptionDraft } from "@/server/services/prescriptions";
import {
  escalateToDoctor,
  getConversationForStaff,
  getEscalationForDoctor,
  listConversations,
  REDACTED,
  replyAsDoctor,
  replyAsStaff,
} from "@/server/services/inbox";
import { expectAppError, makeClinic, makePatient, resetDb, startVisit } from "./helpers";

// 08:00 IST on Tue 1 Dec 2026, so 10:00 today is a bookable future slot.
const NOW = new Date("2026-12-01T02:30:00Z");
const TODAY = "2026-12-01";

type Ctx = Awaited<ReturnType<typeof makeClinic>>;

async function lastBotMessage(patientId: string) {
  return db.whatsAppMessage.findFirst({
    where: { conversation: { patientId }, direction: "OUTBOUND" },
    // Same-millisecond messages are ordered by their (monotonic) id, as in the app.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}
const tap = (c: Ctx, patientId: string, buttonId: string) => handleInbound(c.clinic.id, patientId, { buttonId });
const say = (c: Ctx, patientId: string, text: string) => handleInbound(c.clinic.id, patientId, { text });

describe("WhatsApp bot", () => {
  let c: Ctx;
  let patientId: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await resetDb();
    c = await makeClinic("A");
    patientId = (await makePatient(c.clinic.id, "Asha Pawar")).id;
  });
  afterEach(() => vi.useRealTimers());

  it("books a real appointment that reception sees immediately", async () => {
    await say(c, patientId, "Hi");
    expect((await lastBotMessage(patientId))?.buttons).toContain("m:book");
    await tap(c, patientId, "m:book");
    await tap(c, patientId, `bk:doc:${c.doctor.id}`);
    expect((await lastBotMessage(patientId))?.buttons).toContain(`bk:date:${TODAY}`);
    await tap(c, patientId, `bk:date:${TODAY}`);
    await tap(c, patientId, "bk:time:10:00");
    await tap(c, patientId, "bk:type:IN_PERSON");
    await tap(c, patientId, "bk:confirm");

    expect((await lastBotMessage(patientId))?.body).toMatch(/Booked!/);
    const appts = await listAppointments(c.asReceptionist, { from: TODAY, to: TODAY });
    expect(appts).toHaveLength(1);
    expect(appts[0]).toMatchObject({ source: "WHATSAPP", status: "BOOKED" });
    expect(await db.auditLog.count({ where: { action: "appointment.create", actorId: null } })).toBe(1);
  });

  it("handles a slot taken by reception mid-flow without double booking", async () => {
    const other = await makePatient(c.clinic.id, "Other Person");
    await tap(c, patientId, `bk:doc:${c.doctor.id}`);
    await tap(c, patientId, `bk:date:${TODAY}`);
    await tap(c, patientId, "bk:time:10:00");
    await tap(c, patientId, "bk:type:IN_PERSON");
    await createAppointment(c.asReceptionist, { patientId: other.id, doctorId: c.doctor.id, date: TODAY, time: "10:00", type: "IN_PERSON" });
    await tap(c, patientId, "bk:confirm");
    const msgs = await db.whatsAppMessage.findMany({ where: { conversation: { patientId } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 2 });
    expect(msgs.map((m) => m.body).join(" ")).toMatch(/Sorry/);
    expect(await db.appointment.count({ where: { startsAt: new Date(`${TODAY}T10:00:00+05:30`) } })).toBe(1);
  });

  it("rejects stale or invalid buttons", async () => {
    await tap(c, patientId, "bk:time:10:00"); // no booking in progress
    expect((await lastBotMessage(patientId))?.body).toMatch(/expired/);
    await tap(c, patientId, "bk:confirm");
    expect(await db.appointment.count()).toBe(0);
  });

  it("never lets a patient change another patient's appointment", async () => {
    const other = await makePatient(c.clinic.id, "Other Person");
    const appt = await createAppointment(c.asReceptionist, { patientId: other.id, doctorId: c.doctor.id, date: TODAY, time: "11:00", type: "IN_PERSON" });
    await tap(c, patientId, `cx:confirm:${appt!.id}`);
    await tap(c, patientId, `rs:appt:${appt!.id}`);
    await tap(c, patientId, `ap:confirm:${appt!.id}`);
    const after = await db.appointment.findUniqueOrThrow({ where: { id: appt!.id } });
    expect(after.status).toBe("BOOKED");
    expect(after.patientConfirmedAt).toBeNull();
  });

  it("answers emergencies with the 112 disclaimer and never gives medical advice", async () => {
    await say(c, patientId, "I have chest pain since morning");
    expect((await lastBotMessage(patientId))?.body).toContain("112");
    await say(c, patientId, "Which tablet should I take for fever?");
    const reply = (await lastBotMessage(patientId))!.body;
    expect(reply).toMatch(/can't give medical advice/);
    expect(reply.toLowerCase()).not.toMatch(/paracetamol|tablet|mg/);
  });

  it("supports STOP and START and only messages opted-in patients", async () => {
    await say(c, patientId, "STOP");
    expect((await db.patient.findUniqueOrThrow({ where: { id: patientId } })).whatsappConsent).toBe(false);
    const before = await db.whatsAppMessage.count({ where: { direction: "OUTBOUND" } });
    await createAppointment(c.asReceptionist, { patientId, doctorId: c.doctor.id, date: TODAY, time: "12:00", type: "IN_PERSON" });
    const skipped = await db.notification.findFirstOrThrow({ where: { patientId, type: "APPOINTMENT_CONFIRMATION" } });
    expect(skipped.status).toBe("SKIPPED");
    expect(skipped.lastError).toMatch(/STOP/);
    expect(await db.whatsAppMessage.count({ where: { direction: "OUTBOUND" } })).toBe(before);

    // Only START is accepted while unsubscribed.
    await tap(c, patientId, "m:book");
    expect((await lastBotMessage(patientId))?.body).toMatch(/Reply START/);
    await expectAppError(
      (async () => {
        const conv = await db.whatsAppConversation.findFirstOrThrow({ where: { patientId } });
        return replyAsStaff(c.asReceptionist, { conversationId: conv.id, body: "Hello" });
      })(),
      "CONFLICT",
    );

    await say(c, patientId, "START");
    expect((await db.patient.findUniqueOrThrow({ where: { id: patientId } })).whatsappConsent).toBe(true);
    await createAppointment(c.asReceptionist, { patientId, doctorId: c.doctor.id, date: TODAY, time: "12:30", type: "IN_PERSON" });
    expect(await db.notification.count({ where: { patientId, status: "SENT", type: "APPOINTMENT_CONFIRMATION" } })).toBe(1);
  });

  it("records feedback", async () => {
    await tap(c, patientId, "m:feedback");
    await tap(c, patientId, "fb:rate:4:-");
    await say(c, patientId, "Friendly staff");
    const f = await db.feedback.findFirstOrThrow({ where: { patientId } });
    expect(f).toMatchObject({ rating: 4, comment: "Friendly staff" });
  });
});

describe("notification engine", () => {
  let c: Ctx;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await resetDb();
    c = await makeClinic("A");
  });
  afterEach(() => vi.useRealTimers());

  it("never queues the same notification twice", async () => {
    const p = await makePatient(c.clinic.id);
    const input = { clinicId: c.clinic.id, patientId: p.id, template: "payment.recorded" as const, vars: { amount: "₹1", method: "UPI", invoiceNumber: "X", balanceLine: "" }, dedupeKey: "test:1" };
    expect(await enqueue(db, input)).toBeTruthy();
    expect(await enqueue(db, input)).toBeNull();
    expect(await db.notification.count({ where: { dedupeKey: "test:1" } })).toBe(1);
  });

  it("sends appointment, follow-up and medicine reminders once, even when run twice", async () => {
    const p = await makePatient(c.clinic.id);
    await createAppointment(c.asReceptionist, { patientId: p.id, doctorId: c.doctor.id, date: "2026-12-03", time: "10:00", type: "IN_PERSON" });
    // A finished visit with a follow-up in 3 days and an active prescription.
    const p2 = await makePatient(c.clinic.id, "Second");
    const visit = await startVisit(c, p2.id);
    const rx = await savePrescriptionDraft(c.asDoctor, {
      appointmentId: visit,
      items: [{ medicineName: "Paracetamol 650", dosage: "650 mg", frequency: "1-0-1", durationDays: 5 }],
    });
    await issuePrescription(c.asDoctor, { prescriptionId: rx.id });
    await completeConsultation(c.asDoctor, { appointmentId: visit, diagnosis: "Viral fever", followUpDate: "2026-12-04" });

    const first = await runScheduledReminders(c.clinic.id, { lookaheadHours: 24 * 4 });
    expect(first).toMatchObject({ appointmentReminders: 1, followUps: 1, medicineReminders: 1 });
    const second = await runScheduledReminders(c.clinic.id, { lookaheadHours: 24 * 4 });
    expect(second).toMatchObject({ appointmentReminders: 0, followUps: 0, medicineReminders: 0, delivered: 0 });

    // Medicine reminders are medical content: confidential in the chat.
    const med = await db.whatsAppMessage.findFirstOrThrow({ where: { templateName: "medicine.reminder" } });
    expect(med.confidential).toBe(true);
    const reminder = await db.whatsAppMessage.findFirstOrThrow({ where: { templateName: "appointment.reminder" } });
    expect(reminder.buttons).toContain("ap:confirm:");
  });

  it("respects clinic notification settings", async () => {
    await db.clinic.update({ where: { id: c.clinic.id }, data: { notifyAppointments: false } });
    const p = await makePatient(c.clinic.id);
    await createAppointment(c.asReceptionist, { patientId: p.id, doctorId: c.doctor.id, date: TODAY, time: "10:00", type: "IN_PERSON" });
    const n = await db.notification.findFirstOrThrow({ where: { patientId: p.id } });
    expect(n.status).toBe("SKIPPED");
    expect(n.lastError).toMatch(/settings/);
  });
});

describe("clinic inbox privacy", () => {
  let a: Ctx;
  let b: Ctx;
  let patientId: string;
  let conversationId: string;

  beforeEach(async () => {
    await resetDb();
    a = await makeClinic("A");
    b = await makeClinic("B");
    patientId = (await makePatient(a.clinic.id)).id;
    await tap(a, patientId, "m:talk");
    await tap(a, patientId, "talk:medical");
    await say(a, patientId, "SECRET: my rash is spreading after the cream");
    conversationId = (await db.whatsAppConversation.findFirstOrThrow({ where: { patientId } })).id;
  });

  it("redacts medical messages for reception and admin", async () => {
    for (const actor of [a.asReceptionist, a.asAdmin]) {
      const conv = await getConversationForStaff(actor, conversationId);
      expect(JSON.stringify(conv)).not.toContain("SECRET");
      expect(conv.messages.some((m) => m.body === REDACTED)).toBe(true);
      const list = await listConversations(actor, { status: "all" });
      expect(JSON.stringify(list)).not.toContain("SECRET");
    }
  });

  it("shows the thread only to the doctor it is escalated to", async () => {
    await expectAppError(getEscalationForDoctor(a.asDoctor, conversationId), "FORBIDDEN");
    await expectAppError(getConversationForStaff(a.asDoctor, conversationId), "FORBIDDEN");
    await escalateToDoctor(a.asReceptionist, { conversationId, doctorId: a.doctor.id });
    const thread = await getEscalationForDoctor(a.asDoctor, conversationId);
    expect(JSON.stringify(thread)).toContain("SECRET");
    await replyAsDoctor(a.asDoctor, { conversationId, body: "DOCTOR-REPLY please visit tomorrow" });
    expect(JSON.stringify(await getConversationForStaff(a.asReceptionist, conversationId))).not.toContain("DOCTOR-REPLY");
    // Another clinic sees nothing.
    await expectAppError(getConversationForStaff(b.asAdmin, conversationId), "NOT_FOUND");
    await expectAppError(getEscalationForDoctor(b.asDoctor, conversationId), "NOT_FOUND");
    expect(await listConversations(b.asAdmin, { status: "all" })).toHaveLength(0);
  });

  it("lets a simulated patient open only documents in their own chat", async () => {
    await db.clinic.update({ where: { id: a.clinic.id }, data: { isDemo: true } });
    const visit = await startVisit(a, patientId);
    const rx = await savePrescriptionDraft(a.asDoctor, {
      appointmentId: visit,
      items: [{ medicineName: "Cetirizine", dosage: "10 mg", frequency: "0-0-1", durationDays: 5 }],
    });
    await issuePrescription(a.asDoctor, { prescriptionId: rx.id });
    const docMsg = await db.whatsAppMessage.findFirstOrThrow({ where: { attachmentType: "PRESCRIPTION" } });
    const own = await getSimDocument(patientId, docMsg.id);
    expect(Buffer.from(own!.bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const other = await makePatient(a.clinic.id, "Other Person");
    expect(await getSimDocument(other.id, docMsg.id)).toBeNull();
    // Non-demo clinics are never reachable from the simulator.
    await db.clinic.update({ where: { id: a.clinic.id }, data: { isDemo: false } });
    expect(await getSimDocument(patientId, docMsg.id)).toBeNull();
  });
});
