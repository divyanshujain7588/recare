import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, toDateKey } from "@/lib/time";
import {
  cancelAppointment,
  createAppointment,
  getAvailableSlots,
  rescheduleAppointment,
} from "@/server/services/appointments";
import { checkIn } from "@/server/services/queue";
import { expectAppError, makeClinic, makePatient, resetDb } from "./helpers";

const tomorrow = () => addDays(toDateKey(), 1);

describe("appointment conflicts", () => {
  let ctx: Awaited<ReturnType<typeof makeClinic>>;
  let p1: { id: string };
  let p2: { id: string };

  beforeEach(async () => {
    await resetDb();
    ctx = await makeClinic("A");
    p1 = await makePatient(ctx.clinic.id, "Patient One");
    p2 = await makePatient(ctx.clinic.id, "Patient Two");
  });

  const book = (patientId: string, time: string, date = tomorrow()) =>
    createAppointment(ctx.asReceptionist, { patientId, doctorId: ctx.doctor.id, date, time, type: "IN_PERSON" });

  it("books a free slot and sends a (mock) WhatsApp confirmation", async () => {
    const appt = await book(p1.id, "10:00");
    expect(appt.id).toBeTruthy();
    const n = await db.notification.findFirst({ where: { appointmentId: appt.id } });
    expect(n?.type).toBe("APPOINTMENT_CONFIRMATION");
    expect(n?.status).toBe("SENT");
    const msg = await db.whatsAppMessage.findFirst({ where: { notificationId: n!.id } });
    expect(msg?.direction).toBe("OUTBOUND");
  });

  it("prevents a duplicate booking of the same doctor slot", async () => {
    await book(p1.id, "10:00");
    await expectAppError(book(p2.id, "10:00"), "CONFLICT");
    expect(await db.appointment.count()).toBe(1);
  });

  it("allows only one of two simultaneous bookings for the same slot", async () => {
    const results = await Promise.allSettled([book(p1.id, "11:00"), book(p2.id, "11:00")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.appointment.count({ where: { status: "BOOKED" } })).toBe(1);
  });

  it("prevents the same patient from being double booked with another doctor", async () => {
    const other = await db.user.create({
      data: { clinicId: ctx.clinic.id, role: "DOCTOR", name: "Dr. Two", email: `dr2-${Date.now()}@test.local`, passwordHash: "x" },
    });
    const doc2 = await db.doctorProfile.create({ data: { userId: other.id, clinicId: ctx.clinic.id, specialization: "ENT", slotDurationMinutes: 15 } });
    await db.doctorAvailability.create({ data: { clinicId: ctx.clinic.id, doctorId: doc2.id, dayOfWeek: new Date(`${tomorrow()}T00:00:00Z`).getUTCDay(), startTime: "09:00", endTime: "17:00" } });

    await book(p1.id, "10:00");
    await expectAppError(
      createAppointment(ctx.asReceptionist, { patientId: p1.id, doctorId: doc2.id, date: tomorrow(), time: "10:00", type: "IN_PERSON" }),
      "CONFLICT",
    );
  });

  it("frees the slot when an appointment is cancelled", async () => {
    const appt = await book(p1.id, "10:00");
    await cancelAppointment(ctx.asReceptionist, { appointmentId: appt.id, reason: "Patient unwell" });
    const again = await book(p2.id, "10:00");
    expect(again.id).not.toBe(appt.id);
  });

  it("rejects slots outside the doctor's availability and in the past", async () => {
    await expectAppError(book(p1.id, "18:00"), "VALIDATION");
    await expectAppError(book(p1.id, "10:07"), "VALIDATION");
    await expectAppError(book(p1.id, "10:00", addDays(toDateKey(), -1)), "VALIDATION");
  });

  it("reschedules only into a free slot", async () => {
    const a = await book(p1.id, "10:00");
    await book(p2.id, "10:30");
    await expectAppError(rescheduleAppointment(ctx.asReceptionist, { appointmentId: a.id, date: tomorrow(), time: "10:30" }), "CONFLICT");
    const moved = await rescheduleAppointment(ctx.asReceptionist, { appointmentId: a.id, date: tomorrow(), time: "11:00" });
    expect(moved.startsAt.toISOString()).toBe(new Date(`${tomorrow()}T11:00:00+05:30`).toISOString());
    // The old 10:00 slot is free again.
    await book(p2.id, "10:00");
  });

  it("marks booked slots as unavailable", async () => {
    await book(p1.id, "10:00");
    const { slots } = await getAvailableSlots(ctx.asReceptionist, { doctorId: ctx.doctor.id, date: tomorrow() });
    expect(slots.find((s) => s.time === "10:00")).toMatchObject({ available: false, reason: "booked" });
    expect(slots.find((s) => s.time === "10:15")).toMatchObject({ available: true });
    expect(slots).toHaveLength(32); // 09:00–17:00 in 15-minute slots
  });

  it("only checks in today's appointments", async () => {
    const appt = await book(p1.id, "10:00");
    await expectAppError(checkIn(ctx.asReceptionist, { appointmentId: appt.id }), "CONFLICT");
  });
});
