import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { createPatient } from "@/server/services/patients";
import { createAppointment, setMeetingLink } from "@/server/services/appointments";
import { callNext, checkIn, getTodayQueue, updateQueueEntry } from "@/server/services/queue";
import { completeConsultation, saveConsultationDraft, startConsultation } from "@/server/services/consultations";
import { issuePrescription, savePrescriptionDraft } from "@/server/services/prescriptions";
import { createInvoice, getRevenue, recordPayment } from "@/server/services/billing";
import { getClinicDashboard, getDoctorDashboard } from "@/server/services/dashboard";
import { listFollowUps } from "@/server/services/followups";
import { expectAppError, makeClinic, resetDb } from "./helpers";

// Pin "now" to 08:00 IST on a fixed day so that a 10:00 booking is today and in the future.
const NOW = new Date("2026-12-01T02:30:00Z"); // Tue 1 Dec 2026, 08:00 IST
const TODAY = "2026-12-01";

describe("end-to-end clinic visit", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await resetDb();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("register → book → check in → doctor calls → consultation → prescription → bill → payment", async () => {
    const c = await makeClinic("A");

    // 1. Reception registers the patient.
    const patient = await createPatient(c.asReceptionist, {
      fullName: "Kiran Rao",
      gender: "FEMALE",
      ageMode: "age",
      ageYears: 36,
      mobile: "98111 22334",
      whatsappConsent: true,
    });

    // 2. Reception books a 10:00 appointment today.
    const appt = await createAppointment(c.asReceptionist, {
      patientId: patient.id,
      doctorId: c.doctor.id,
      date: TODAY,
      time: "10:00",
      type: "IN_PERSON",
      reason: "Fever",
    });
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe("BOOKED");

    // 3. Reception checks the patient in: token 1, WAITING in the doctor's queue.
    const entry = await checkIn(c.asReceptionist, { appointmentId: appt.id });
    expect(entry.tokenNumber).toBe(1);
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe("WAITING");
    const doctorQueue = await getTodayQueue(c.asDoctor);
    expect(doctorQueue.entries.map((e) => e.status)).toEqual(["WAITING"]);
    expect((await getDoctorDashboard(c.asDoctor)).stats.waiting).toBe(1);

    // Reception cannot complete a consultation on the doctor's behalf.
    await expectAppError(updateQueueEntry(c.asReceptionist, { entryId: entry.id, action: "complete" }), "FORBIDDEN");

    // 4. Doctor calls the next patient: IN_CONSULTATION with a draft consultation.
    const called = await callNext(c.asDoctor, { doctorId: c.doctor.id });
    expect(called.appointmentId).toBe(appt.id);
    await expectAppError(callNext(c.asDoctor, { doctorId: c.doctor.id }), "CONFLICT"); // nobody else waiting
    expect((await getDoctorDashboard(c.asDoctor)).current?.id).toBe(appt.id);

    // 5. Doctor records the consultation (draft, then complete with a follow-up).
    await saveConsultationDraft(c.asDoctor, {
      appointmentId: appt.id,
      chiefComplaint: "Fever since 2 days",
      bloodPressure: "120/80",
      temperatureC: "38.4",
      pulse: "88",
      weightKg: "62",
    });

    // 6. Doctor issues a prescription.
    const rx = await savePrescriptionDraft(c.asDoctor, {
      appointmentId: appt.id,
      items: [
        { medicineName: "Paracetamol 650", dosage: "650 mg", frequency: "1-0-1", durationDays: 3, timing: "After food" },
        { medicineName: "ORS", dosage: "1 sachet", frequency: "1-1-1", durationDays: 2 },
      ],
      advice: "Fluids and rest",
    });
    await issuePrescription(c.asDoctor, { prescriptionId: rx.id });

    await completeConsultation(c.asDoctor, {
      appointmentId: appt.id,
      chiefComplaint: "Fever since 2 days",
      bloodPressure: "120/80",
      temperatureC: "38.4",
      pulse: "88",
      weightKg: "62",
      diagnosis: "Acute viral fever",
      followUpDate: "2026-12-08",
    });
    const done = await db.appointment.findUniqueOrThrow({ where: { id: appt.id }, include: { queueEntry: true, consultation: true } });
    expect(done.status).toBe("COMPLETED");
    expect(done.queueEntry?.status).toBe("COMPLETED");
    expect(done.consultation?.temperatureC).toBe(38.4);

    // Reception sees the follow-up date (no medical notes) and the visit as ready to bill.
    const followUps = await listFollowUps(c.asReceptionist);
    expect(followUps.map((f) => f.followUpDate)).toEqual(["2026-12-08"]);
    expect((await getClinicDashboard(c.asReceptionist)).stats.readyToBill).toBe(1);

    // 7. Reception creates the bill: fee + one extra item, with a discount.
    const invoice = await createInvoice(c.asReceptionist, {
      appointmentId: appt.id,
      items: [
        { kind: "CONSULTATION", description: "Consultation", quantity: 1, unitPriceRupees: 500 },
        { kind: "PROCEDURE", description: "Nebulisation", quantity: 1, unitPriceRupees: 250 },
      ],
      discountRupees: 50,
    });
    expect(invoice.total).toBe(70000);

    // 8. Reception records payment.
    const pay = await recordPayment(c.asReceptionist, { invoiceId: invoice.id, amountRupees: 700, method: "UPI", reference: "UPI42" });
    expect(pay.status).toBe("PAID");

    // Both dashboards reflect it.
    const clinicDash = await getClinicDashboard(c.asAdmin);
    expect(clinicDash.stats.completedToday).toBe(1);
    expect(clinicDash.stats.readyToBill).toBe(0);
    expect(clinicDash.revenue?.collectedToday).toBe(70000);
    const doctorDash = await getDoctorDashboard(c.asDoctor);
    expect(doctorDash.stats.completedToday).toBe(1);
    expect(doctorDash.revenue.collectedToday).toBe(70000);
    expect((await getRevenue(c.asDoctor)).collectedMonth).toBe(70000);

    // The patient received each event once through the mock WhatsApp provider, with no diagnosis in any message.
    const notes = await db.notification.findMany({ where: { patientId: patient.id }, orderBy: { createdAt: "asc" } });
    expect(notes.map((n) => n.type)).toEqual(["APPOINTMENT_CONFIRMATION", "PRESCRIPTION", "CONSULTATION_COMPLETED", "INVOICE", "PAYMENT_RECEIVED"]);
    expect(notes.every((n) => n.status === "SENT")).toBe(true);
    const chat = await db.whatsAppMessage.findMany({ where: { conversation: { patientId: patient.id } } });
    expect(chat).toHaveLength(5);
    expect(JSON.stringify(chat).toLowerCase()).not.toContain("viral");

    // Every step was audited.
    const actions = (await db.auditLog.findMany({ where: { clinicId: c.clinic.id }, select: { action: true } })).map((r) => r.action);
    for (const a of ["patient.create", "appointment.create", "queue.checkIn", "queue.callNext", "prescription.issue", "consultation.complete", "invoice.create", "payment.record"]) {
      expect(actions).toContain(a);
    }
  });

  it("supports an online consultation started by the doctor with a manual meeting link", async () => {
    const c = await makeClinic("A");
    const p = await createPatient(c.asReceptionist, { fullName: "Online Patient", gender: "MALE", ageMode: "age", ageYears: 30, mobile: "9876500000", whatsappConsent: false });
    const appt = await createAppointment(c.asReceptionist, {
      patientId: p.id,
      doctorId: c.doctor.id,
      date: TODAY,
      time: "11:00",
      type: "ONLINE",
      onlineMode: "VIDEO",
    });
    await expect(setMeetingLink(c.asDoctor, { appointmentId: appt.id, meetingLink: "not-a-link" })).rejects.toThrow();
    await setMeetingLink(c.asDoctor, { appointmentId: appt.id, meetingLink: "https://meet.example.com/abc" });
    await startConsultation(c.asDoctor, { appointmentId: appt.id });
    await completeConsultation(c.asDoctor, { appointmentId: appt.id, diagnosis: "Allergic rhinitis" });
    const done = await db.appointment.findUniqueOrThrow({ where: { id: appt.id } });
    expect(done.status).toBe("COMPLETED");
    expect(done.meetingLink).toBe("https://meet.example.com/abc");
    // Notifications are skipped without WhatsApp consent.
    expect(await db.notification.count({ where: { patientId: p.id, status: "PENDING" } })).toBe(0);
  });

  it("blocks starting an in-person visit before reception checks the patient in", async () => {
    const c = await makeClinic("A");
    const p = await createPatient(c.asReceptionist, { fullName: "Early Bird", gender: "MALE", ageMode: "age", ageYears: 30, mobile: "9876500001", whatsappConsent: true });
    const appt = await createAppointment(c.asReceptionist, { patientId: p.id, doctorId: c.doctor.id, date: TODAY, time: "12:00", type: "IN_PERSON" });
    await expectAppError(startConsultation(c.asDoctor, { appointmentId: appt.id }), "CONFLICT");
    await expectAppError(startConsultation(c.asReceptionist, { appointmentId: appt.id }), "FORBIDDEN");
  });
});
