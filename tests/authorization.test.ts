import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, toDateKey } from "@/lib/time";
import { createAppointment, listAppointments } from "@/server/services/appointments";
import { authenticate } from "@/server/services/auth";
import { createPatient, getPatientForStaff, listPatients } from "@/server/services/patients";
import { checkInWalkIn, updateQueueEntry } from "@/server/services/queue";
import { createStaff, setStaffActive, updateClinicProfile } from "@/server/services/settings";
import { expectAppError, makeClinic, makePatient, resetDb } from "./helpers";

const newPatient = { fullName: "Ravi Kumar", gender: "MALE", ageMode: "age", ageYears: 40, mobile: "9123456780", whatsappConsent: false };
const newStaff = { name: "New Receptionist", email: "new.staff@test.local", role: "RECEPTIONIST", password: "Welcome123" };

describe("server-side authorization", () => {
  let a: Awaited<ReturnType<typeof makeClinic>>;

  beforeEach(async () => {
    await resetDb();
    a = await makeClinic("A");
  });

  it("blocks receptionists from managing staff and clinic settings", async () => {
    await expectAppError(createStaff(a.asReceptionist, newStaff), "FORBIDDEN");
    await expectAppError(
      updateClinicProfile(a.asReceptionist, { name: "Hacked", phone: "9800000000", openingTime: "09:00", closingTime: "18:00" }),
      "FORBIDDEN",
    );
    await expectAppError(setStaffActive(a.asReceptionist, { userId: a.users.admin.id, isActive: false }), "FORBIDDEN");
  });

  it("lets the clinic admin add staff and creates a doctor schedule", async () => {
    const user = await createStaff(a.asAdmin, newStaff);
    expect(user.role).toBe("RECEPTIONIST");
    const doctor = await createStaff(a.asAdmin, {
      name: "Dr. New",
      email: "dr.new@test.local",
      role: "DOCTOR",
      password: "Welcome123",
      specialization: "ENT",
      consultationFeeRupees: 700,
      slotDurationMinutes: 20,
    });
    const profile = await db.doctorProfile.findUnique({ where: { userId: doctor.id }, include: { availability: true } });
    expect(profile?.consultationFee).toBe(70000);
    expect(profile?.availability.length).toBe(12);
    await expectAppError(createStaff(a.asAdmin, newStaff), "CONFLICT"); // duplicate email
  });

  it("blocks doctors from front-desk mutations in Phase 1", async () => {
    const p = await makePatient(a.clinic.id);
    await expectAppError(createPatient(a.asDoctor, newPatient), "FORBIDDEN");
    await expectAppError(
      createAppointment(a.asDoctor, { patientId: p.id, doctorId: a.doctor.id, date: addDays(toDateKey(), 1), time: "10:00", type: "IN_PERSON" }),
      "FORBIDDEN",
    );
    await expectAppError(checkInWalkIn(a.asDoctor, { patientId: p.id, doctorId: a.doctor.id }), "FORBIDDEN");
  });

  it("prevents an admin from deactivating their own account", async () => {
    await expectAppError(setStaffActive(a.asAdmin, { userId: a.users.admin.id, isActive: false }), "CONFLICT");
  });

  it("rejects login for deactivated users and wrong passwords", async () => {
    expect(await authenticate(a.users.receptionist.email, "Test@1234")).not.toBeNull();
    expect(await authenticate(a.users.receptionist.email, "wrong-password")).toBeNull();
    expect(await authenticate("nobody@test.local", "Test@1234")).toBeNull();
    await setStaffActive(a.asAdmin, { userId: a.users.receptionist.id, isActive: false });
    expect(await authenticate(a.users.receptionist.email, "Test@1234")).toBeNull();
  });
});

describe("clinic data isolation", () => {
  let a: Awaited<ReturnType<typeof makeClinic>>;
  let b: Awaited<ReturnType<typeof makeClinic>>;

  beforeEach(async () => {
    await resetDb();
    a = await makeClinic("A");
    b = await makeClinic("B");
  });

  it("never returns another clinic's patients", async () => {
    const pa = await makePatient(a.clinic.id, "Only In A");
    await makePatient(b.clinic.id, "Only In B");
    await expectAppError(getPatientForStaff(b.asAdmin, pa.id), "NOT_FOUND");
    const list = await listPatients(b.asReceptionist, {});
    expect(list.rows.map((r) => r.fullName)).toEqual(["Only In B"]);
  });

  it("cannot book another clinic's patient or doctor", async () => {
    const pa = await makePatient(a.clinic.id);
    const pb = await makePatient(b.clinic.id);
    const date = addDays(toDateKey(), 1);
    await expectAppError(createAppointment(b.asReceptionist, { patientId: pa.id, doctorId: b.doctor.id, date, time: "10:00", type: "IN_PERSON" }), "NOT_FOUND");
    await expectAppError(createAppointment(b.asReceptionist, { patientId: pb.id, doctorId: a.doctor.id, date, time: "10:00", type: "IN_PERSON" }), "NOT_FOUND");
  });

  it("cannot change another clinic's queue or staff", async () => {
    const pa = await makePatient(a.clinic.id);
    const entry = await checkInWalkIn(a.asReceptionist, { patientId: pa.id, doctorId: a.doctor.id });
    await expectAppError(updateQueueEntry(b.asAdmin, { entryId: entry.id, action: "start" }), "NOT_FOUND");
    await expectAppError(setStaffActive(b.asAdmin, { userId: a.users.receptionist.id, isActive: false }), "NOT_FOUND");
  });

  it("generates sequential patient IDs per clinic", async () => {
    const one = await createPatient(a.asReceptionist, newPatient);
    const two = await createPatient(a.asReceptionist, { ...newPatient, fullName: "Second Person" });
    expect(one.patientCode).toMatch(/-00001$/);
    expect(two.patientCode).toMatch(/-00002$/);
    await expectAppError(createPatient(a.asReceptionist, newPatient), "CONFLICT"); // same name + mobile
  });

  it("limits doctors to their own appointments", async () => {
    const p = await makePatient(a.clinic.id);
    const date = addDays(toDateKey(), 1);
    await createAppointment(a.asReceptionist, { patientId: p.id, doctorId: a.doctor.id, date, time: "10:00", type: "ONLINE", onlineMode: "VIDEO" });
    const other = await db.user.create({ data: { clinicId: a.clinic.id, role: "DOCTOR", name: "Dr. Other", email: `o-${Date.now()}@test.local`, passwordHash: "x" } });
    const otherProfile = await db.doctorProfile.create({ data: { userId: other.id, clinicId: a.clinic.id, specialization: "ENT" } });
    const own = await listAppointments(a.asDoctor, { from: date, to: date });
    const others = await listAppointments({ ...a.asDoctor, userId: other.id, doctorProfileId: otherProfile.id }, { from: date, to: date, doctorId: a.doctor.id });
    expect(own).toHaveLength(1);
    expect(others).toHaveLength(0);
  });
});

describe("medical privacy in the Clinic Panel", () => {
  it("does not expose diagnosis, notes or prescriptions to staff", async () => {
    await resetDb();
    const a = await makeClinic("A");
    const p = await makePatient(a.clinic.id);
    const start = new Date(Date.now() - 86400000);
    const appt = await db.appointment.create({
      data: { clinicId: a.clinic.id, patientId: p.id, doctorId: a.doctor.id, startsAt: start, endsAt: new Date(start.getTime() + 900000), status: "COMPLETED" },
    });
    const consult = await db.consultation.create({
      data: { clinicId: a.clinic.id, appointmentId: appt.id, doctorId: a.doctor.id, patientId: p.id, diagnosis: "SECRET-DIAGNOSIS", clinicalNotes: "SECRET-NOTES" },
    });
    await db.prescription.create({
      data: { clinicId: a.clinic.id, consultationId: consult.id, doctorId: a.doctor.id, patientId: p.id, items: { create: [{ medicineName: "SECRET-MEDICINE", dosage: "1", frequency: "1-0-1", durationDays: 3 }] } },
    });

    for (const actor of [a.asAdmin, a.asReceptionist]) {
      const profile = await getPatientForStaff(actor, p.id);
      const json = JSON.stringify(profile);
      expect(json).not.toContain("SECRET");
      expect(profile.appointments).toHaveLength(1);
    }
  });
});
