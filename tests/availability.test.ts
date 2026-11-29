import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, toDateKey } from "@/lib/time";
import { createAppointment, getAvailableSlots } from "@/server/services/appointments";
import { addLeave, getAvailability, removeLeave, updateAvailability } from "@/server/services/availability";
import { dayFromWindows, windowsForDay } from "@/lib/scheduling";
import { expectAppError, makeClinic, makePatient, resetDb } from "./helpers";

const week = (overrides: Partial<{ startTime: string; endTime: string; breakStart: string | null; breakEnd: string | null; working: boolean }> = {}) =>
  [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    working: true,
    startTime: "09:00",
    endTime: "13:00",
    breakStart: "11:00",
    breakEnd: "11:30",
    ...overrides,
  }));

describe("break windows (pure)", () => {
  it("splits a day around the break and back", () => {
    const w = windowsForDay({ startTime: "09:00", endTime: "13:00", breakStart: "11:00", breakEnd: "11:30" });
    expect(w).toEqual([
      { startTime: "09:00", endTime: "11:00" },
      { startTime: "11:30", endTime: "13:00" },
    ]);
    expect(dayFromWindows(1, w)).toMatchObject({ working: true, startTime: "09:00", endTime: "13:00", breakStart: "11:00", breakEnd: "11:30" });
  });
});

describe("doctor availability", () => {
  let a: Awaited<ReturnType<typeof makeClinic>>;
  const tomorrow = () => addDays(toDateKey(), 1);

  beforeEach(async () => {
    await resetDb();
    a = await makeClinic("A");
  });

  it("lets a doctor set hours, breaks and slot length, and the booking calendar follows", async () => {
    await updateAvailability(a.asDoctor, { slotDurationMinutes: 30, isAvailableOnline: true, days: week() });
    const { slots } = await getAvailableSlots(a.asReceptionist, { doctorId: a.doctor.id, date: tomorrow() });
    expect(slots.map((s) => s.time)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:30", "12:00", "12:30"]);

    const p = await makePatient(a.clinic.id);
    await expectAppError(
      createAppointment(a.asReceptionist, { patientId: p.id, doctorId: a.doctor.id, date: tomorrow(), time: "11:00", type: "IN_PERSON" }),
      "VALIDATION",
    ); // inside the break
    const { days } = await getAvailability(a.asDoctor);
    expect(days[1]).toMatchObject({ breakStart: "11:00", breakEnd: "11:30" });
  });

  it("validates schedules", async () => {
    await expect(updateAvailability(a.asDoctor, { slotDurationMinutes: 15, isAvailableOnline: true, days: week({ endTime: "08:00" }) })).rejects.toThrow();
    await expect(
      updateAvailability(a.asDoctor, { slotDurationMinutes: 15, isAvailableOnline: true, days: week({ breakStart: "08:00", breakEnd: "09:30" }) }),
    ).rejects.toThrow();
    await expect(updateAvailability(a.asDoctor, { slotDurationMinutes: 25, isAvailableOnline: true, days: week() })).rejects.toThrow();
  });

  it("blocks booking on a leave day and refuses leave over existing bookings", async () => {
    const p = await makePatient(a.clinic.id);
    const day2 = addDays(toDateKey(), 2);
    await addLeave(a.asDoctor, { date: day2, reason: "Conference" });
    const res = await getAvailableSlots(a.asReceptionist, { doctorId: a.doctor.id, date: day2 });
    expect(res).toEqual({ slots: [], onLeave: true });
    await expectAppError(
      createAppointment(a.asReceptionist, { patientId: p.id, doctorId: a.doctor.id, date: day2, time: "10:00", type: "IN_PERSON" }),
      "VALIDATION",
    );

    await createAppointment(a.asReceptionist, { patientId: p.id, doctorId: a.doctor.id, date: tomorrow(), time: "10:00", type: "IN_PERSON" });
    await expectAppError(addLeave(a.asDoctor, { date: tomorrow() }), "CONFLICT");
    await expectAppError(addLeave(a.asDoctor, { date: day2 }), "CONFLICT"); // duplicate
    await expectAppError(addLeave(a.asDoctor, { date: addDays(toDateKey(), -1) }), "CONFLICT"); // past

    const leave = await db.doctorLeave.findFirstOrThrow({ where: { date: day2 } });
    await removeLeave(a.asDoctor, { leaveId: leave.id });
    expect((await getAvailableSlots(a.asReceptionist, { doctorId: a.doctor.id, date: day2 })).slots.length).toBeGreaterThan(0);
  });

  it("restricts who can change a schedule", async () => {
    await expectAppError(updateAvailability(a.asReceptionist, { slotDurationMinutes: 15, isAvailableOnline: true, days: week() }), "FORBIDDEN");
    const other = await db.user.create({ data: { clinicId: a.clinic.id, role: "DOCTOR", name: "Dr. B", email: `b-${Date.now()}@test.local`, passwordHash: "x" } });
    const otherProfile = await db.doctorProfile.create({ data: { userId: other.id, clinicId: a.clinic.id, specialization: "ENT" } });
    await expectAppError(
      updateAvailability(a.asDoctor, { doctorId: otherProfile.id, slotDurationMinutes: 15, isAvailableOnline: true, days: week() }),
      "FORBIDDEN",
    );
    // A Clinic Admin can manage any doctor in their clinic.
    await updateAvailability(a.asAdmin, { doctorId: otherProfile.id, slotDurationMinutes: 20, isAvailableOnline: false, days: week() });
    expect((await db.doctorProfile.findUniqueOrThrow({ where: { id: otherProfile.id } })).slotDurationMinutes).toBe(20);
  });

  it("refuses online bookings when the doctor does not consult online", async () => {
    await updateAvailability(a.asDoctor, { slotDurationMinutes: 15, isAvailableOnline: false, days: week({ breakStart: null, breakEnd: null }) });
    const p = await makePatient(a.clinic.id);
    await expectAppError(
      createAppointment(a.asReceptionist, { patientId: p.id, doctorId: a.doctor.id, date: tomorrow(), time: "10:00", type: "ONLINE", onlineMode: "VIDEO" }),
      "VALIDATION",
    );
  });
});
