import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import type { ActorContext } from "@/server/services/context";
import { FEATURE_KEYS } from "@/lib/plans";

let counter = 0;
const uid = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function resetDb() {
  await db.$transaction([
    db.auditLog.deleteMany(),
    db.feedback.deleteMany(),
    db.notification.deleteMany(),
    db.invoiceItem.deleteMany(),
    db.medicalHistory.deleteMany(),
    db.doctorLeave.deleteMany(),
    db.whatsAppMessage.deleteMany(),
    db.whatsAppConversation.deleteMany(),
    db.payment.deleteMany(),
    db.invoice.deleteMany(),
    db.prescriptionItem.deleteMany(),
    db.prescription.deleteMany(),
    db.consultation.deleteMany(),
    db.queueEntry.deleteMany(),
    db.appointment.deleteMany(),
    db.patient.deleteMany(),
    db.doctorAvailability.deleteMany(),
    db.doctorProfile.deleteMany(),
    db.session.deleteMany(),
    db.user.deleteMany(),
    db.clinic.deleteMany(),
  ]);
}

let cachedHash: string | undefined;

/** A clinic with one admin, one receptionist and one doctor available every day 09:00–17:00 (15-min slots). */
export async function makeClinic(code: string) {
  cachedHash ??= await hashPassword("Test@1234");
  // Tests exercise every feature, so test clinics are on Pro Max with every extra switched on unless a test changes it.
  const clinic = await db.clinic.create({
    data: { name: `Clinic ${code}`, code: `${code}${uid()}`.slice(0, 12), phone: "9800000000", plan: "PRO_MAX", enabledFeatures: FEATURE_KEYS.join(",") },
  });

  const mkUser = (role: Role, name: string) =>
    db.user.create({
      data: { clinicId: clinic.id, role, name, email: `${role.toLowerCase()}-${uid()}@test.local`, passwordHash: cachedHash! },
    });

  const admin = await mkUser("CLINIC_ADMIN", "Admin");
  const receptionist = await mkUser("RECEPTIONIST", "Reception");
  const doctorUser = await mkUser("DOCTOR", "Dr. Test");
  const doctor = await db.doctorProfile.create({
    data: { userId: doctorUser.id, clinicId: clinic.id, specialization: "General Physician", slotDurationMinutes: 15 },
  });
  await db.doctorAvailability.createMany({
    data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      clinicId: clinic.id,
      doctorId: doctor.id,
      dayOfWeek,
      startTime: "09:00",
      endTime: "17:00",
    })),
  });

  const actor = (u: { id: string; role: Role }, doctorProfileId: string | null = null): ActorContext => ({
    userId: u.id,
    clinicId: clinic.id,
    role: u.role,
    doctorProfileId,
  });

  return {
    clinic,
    doctor,
    users: { admin, receptionist, doctorUser },
    asAdmin: actor(admin),
    asReceptionist: actor(receptionist),
    asDoctor: actor(doctorUser, doctor.id),
  };
}

export async function makePatient(clinicId: string, name = "Test Patient") {
  const n = uid();
  return db.patient.create({
    data: {
      clinicId,
      patientCode: `T-${n}`,
      fullName: name,
      gender: "FEMALE",
      mobile: "9876543210",
      ageYears: 30,
      ageRecordedAt: new Date(),
      whatsappConsent: true,
    },
  });
}

/** Expects a promise to reject with an AppError of the given code. */
export async function expectAppError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (err) {
    const actual = (err as { code?: string }).code;
    if (actual !== code) throw new Error(`Expected AppError ${code}, got ${actual ?? String(err)}`);
    return err as Error;
  }
  throw new Error(`Expected AppError ${code}, but the call succeeded`);
}

/** Walk-in + doctor "call next": returns an appointment that is IN_CONSULTATION with a draft consultation. */
export async function startVisit(ctx: Awaited<ReturnType<typeof makeClinic>>, patientId: string) {
  const { checkInWalkIn, callNext } = await import("@/server/services/queue");
  await checkInWalkIn(ctx.asReceptionist, { patientId, doctorId: ctx.doctor.id });
  const res = await callNext(ctx.asDoctor, { doctorId: ctx.doctor.id });
  return res.appointmentId;
}

/** Runs startVisit and completes the consultation with a diagnosis. */
export async function completedVisit(ctx: Awaited<ReturnType<typeof makeClinic>>, patientId: string) {
  const { completeConsultation } = await import("@/server/services/consultations");
  const appointmentId = await startVisit(ctx, patientId);
  await completeConsultation(ctx.asDoctor, { appointmentId, diagnosis: "Viral fever" });
  return appointmentId;
}
