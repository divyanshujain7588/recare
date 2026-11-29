import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AppError, conflict, forbidden, notFound } from "@/lib/errors";
import { formatDate, toDateKey } from "@/lib/time";
import { appointmentIdSchema, consultationSchema, medicalHistorySchema } from "@/lib/validation/schemas";
import { PATIENT_BASIC_SELECT } from "./patients";
import { beginConsultation } from "./queue";
import { assertCan, audit, type ActorContext } from "./context";

/**
 * Medical-record access rules (enforced here, not in the UI):
 * - Only doctors hold "medical.view". Admin and reception never reach these functions.
 * - A doctor may read a patient's medical record only if that patient has an appointment with them in this clinic.
 * - A doctor may write only to consultations of their own appointments.
 */
export async function assertMedicalAccess(actor: ActorContext, patientId: string) {
  assertCan(actor, "medical.view");
  const patient = await db.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } });
  if (!patient) throw notFound("Patient");
  const relation = await db.appointment.findFirst({
    where: { patientId, clinicId: actor.clinicId, doctorId: actor.doctorProfileId ?? "__none__" },
    select: { id: true },
  });
  if (!relation) throw forbidden("You can only open records of patients who have an appointment with you.");
}

/** Loads one of the doctor's own appointments, or fails with NOT_FOUND / FORBIDDEN. */
async function ownAppointment(actor: ActorContext, appointmentId: string) {
  assertCan(actor, "medical.write");
  const appt = await db.appointment.findFirst({
    where: { id: appointmentId, clinicId: actor.clinicId },
    select: {
      id: true,
      doctorId: true,
      patientId: true,
      status: true,
      type: true,
      startsAt: true,
      queueEntry: { select: { id: true, status: true } },
      consultation: { select: { id: true, status: true } },
    },
  });
  if (!appt) throw notFound("Appointment");
  if (appt.doctorId !== actor.doctorProfileId) throw forbidden("This appointment belongs to another doctor.");
  return appt;
}

const CONSULTATION_FIELDS = {
  id: true,
  status: true,
  chiefComplaint: true,
  symptoms: true,
  bloodPressure: true,
  temperatureC: true,
  pulse: true,
  weightKg: true,
  diagnosis: true,
  clinicalNotes: true,
  followUpDate: true,
  startedAt: true,
  completedAt: true,
} satisfies Prisma.ConsultationSelect;

const PRESCRIPTION_SELECT = {
  id: true,
  version: true,
  status: true,
  advice: true,
  followUpDate: true,
  followUpNotes: true,
  issuedAt: true,
  createdAt: true,
  supersedesId: true,
  items: {
    select: { id: true, medicineName: true, dosage: true, frequency: true, durationDays: true, timing: true, instructions: true },
    orderBy: { sortOrder: "asc" },
  },
} satisfies Prisma.PrescriptionSelect;

export type PrescriptionView = Prisma.PrescriptionGetPayload<{ select: typeof PRESCRIPTION_SELECT }>;

/** Everything the consultation screen needs. Logged as a sensitive access. */
export async function getConsultationWorkspace(actor: ActorContext, appointmentId: string) {
  const own = await ownAppointment(actor, appointmentId);
  const [appointment, history, previousVisits, clinic] = await Promise.all([
    db.appointment.findUniqueOrThrow({
      where: { id: own.id },
      select: {
        id: true,
        startsAt: true,
        type: true,
        status: true,
        onlineMode: true,
        meetingLink: true,
        reason: true,
        source: true,
        queueEntry: { select: { tokenNumber: true, status: true } },
        patient: { select: PATIENT_BASIC_SELECT },
        doctor: {
          select: { id: true, specialization: true, qualification: true, registrationNumber: true, user: { select: { name: true } } },
        },
        consultation: {
          select: { ...CONSULTATION_FIELDS, prescriptions: { select: PRESCRIPTION_SELECT, orderBy: { version: "desc" } } },
        },
      },
    }),
    db.medicalHistory.findUnique({ where: { patientId: own.patientId } }),
    db.consultation.findMany({
      where: { clinicId: actor.clinicId, patientId: own.patientId, status: "COMPLETED", appointmentId: { not: own.id } },
      select: {
        id: true,
        startedAt: true,
        chiefComplaint: true,
        diagnosis: true,
        bloodPressure: true,
        temperatureC: true,
        pulse: true,
        weightKg: true,
        followUpDate: true,
        doctor: { select: { user: { select: { name: true } } } },
        prescriptions: {
          where: { status: "ISSUED" },
          select: { id: true, version: true, items: { select: { medicineName: true, dosage: true, frequency: true }, orderBy: { sortOrder: "asc" } } },
        },
      },
      orderBy: { startedAt: "desc" },
      take: 20,
    }),
    db.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { name: true, phone: true, addressLine: true, city: true } }),
  ]);
  await audit(db, actor, "consultation.view", "Appointment", own.id, { patientId: own.patientId });
  return { appointment, history, previousVisits, clinic };
}

/** Starts a consultation from the doctor's side (online visits, or a waiting patient picked directly). */
export async function startConsultation(actor: ActorContext, raw: unknown) {
  assertCan(actor, "queue.doctor");
  const { appointmentId } = appointmentIdSchema.parse(raw);
  const appt = await ownAppointment(actor, appointmentId);
  if (appt.status === "IN_CONSULTATION") return { appointmentId: appt.id };
  if (toDateKey(appt.startsAt) !== toDateKey()) throw conflict("Only today's appointments can be started.");
  const inQueue = appt.status === "WAITING" || appt.status === "CHECKED_IN";
  const onlineBooked = appt.status === "BOOKED" && appt.type === "ONLINE";
  if (!inQueue && !onlineBooked) {
    throw conflict(
      appt.status === "BOOKED" ? "The patient has not been checked in by reception yet." : "This appointment cannot be started.",
    );
  }
  await db.$transaction(async (tx) => {
    await beginConsultation(tx, actor, {
      id: appt.id,
      doctorId: appt.doctorId,
      patientId: appt.patientId,
      queueEntryId: appt.queueEntry?.id ?? null,
    });
    await audit(tx, actor, "consultation.start", "Appointment", appt.id);
  });
  return { appointmentId: appt.id };
}

function consultationData(input: ReturnType<typeof consultationSchema.parse>) {
  return {
    chiefComplaint: input.chiefComplaint ?? null,
    symptoms: input.symptoms ?? null,
    bloodPressure: input.bloodPressure ?? null,
    temperatureC: input.temperatureC ?? null,
    pulse: input.pulse == null ? null : Math.round(input.pulse),
    weightKg: input.weightKg ?? null,
    diagnosis: input.diagnosis ?? null,
    clinicalNotes: input.clinicalNotes ?? null,
    followUpDate: input.followUpDate ?? null,
  };
}

async function editableConsultation(actor: ActorContext, appointmentId: string) {
  const appt = await ownAppointment(actor, appointmentId);
  if (!appt.consultation) throw conflict("Start the consultation first.");
  if (appt.consultation.status === "COMPLETED") throw conflict("This consultation is completed and can no longer be edited.");
  return { appt, consultationId: appt.consultation.id };
}

export async function saveConsultationDraft(actor: ActorContext, raw: unknown) {
  const input = consultationSchema.parse(raw);
  const { appt, consultationId } = await editableConsultation(actor, input.appointmentId);
  return db.$transaction(async (tx) => {
    const res = await tx.consultation.updateMany({
      where: { id: consultationId, status: "IN_PROGRESS" },
      data: consultationData(input),
    });
    if (res.count === 0) throw conflict("This consultation is completed and can no longer be edited.");
    await audit(tx, actor, "consultation.saveDraft", "Consultation", consultationId, { appointmentId: appt.id });
    return { consultationId };
  });
}

/** Completes the visit: consultation, appointment and queue entry close together. */
export async function completeConsultation(actor: ActorContext, raw: unknown) {
  const input = consultationSchema.parse(raw);
  const { appt, consultationId } = await editableConsultation(actor, input.appointmentId);
  const errors: Record<string, string> = {};
  if (!input.diagnosis) errors.diagnosis = "Enter a diagnosis before completing";
  if (input.followUpDate && input.followUpDate <= toDateKey()) errors.followUpDate = "Follow-up must be after today";
  if (Object.keys(errors).length) throw new AppError("VALIDATION", "Please fix the highlighted fields.", errors);

  return db.$transaction(async (tx) => {
    const now = new Date();
    const res = await tx.consultation.updateMany({
      where: { id: consultationId, status: "IN_PROGRESS" },
      data: { ...consultationData(input), status: "COMPLETED", completedAt: now },
    });
    if (res.count === 0) throw conflict("This consultation is already completed.");
    await tx.appointment.update({ where: { id: appt.id }, data: { status: "COMPLETED" } });
    if (appt.queueEntry) {
      await tx.queueEntry.update({ where: { id: appt.queueEntry.id }, data: { status: "COMPLETED", completedAt: now } });
    }
    const patient = await tx.patient.findUniqueOrThrow({ where: { id: appt.patientId }, select: { whatsappConsent: true } });
    await tx.notification.create({
      data: {
        clinicId: actor.clinicId,
        patientId: appt.patientId,
        appointmentId: appt.id,
        channel: "WHATSAPP",
        type: input.followUpDate ? "FOLLOW_UP" : "GENERAL",
        status: patient.whatsappConsent ? "PENDING" : "SKIPPED",
        title: "Thank you for visiting",
        // Deliberately no medical content: the message only confirms the visit and any follow-up date.
        body: input.followUpDate
          ? `Thank you for visiting. Your follow-up is due on ${formatDate(new Date(`${input.followUpDate}T00:00:00Z`))}.`
          : "Thank you for visiting. Get well soon.",
      },
    });
    await audit(tx, actor, "consultation.complete", "Consultation", consultationId, {
      appointmentId: appt.id,
      followUp: !!input.followUpDate,
    });
    return { consultationId };
  });
}

export async function saveMedicalHistory(actor: ActorContext, raw: unknown) {
  assertCan(actor, "medical.write");
  const input = medicalHistorySchema.parse(raw);
  await assertMedicalAccess(actor, input.patientId);
  const data = {
    allergies: input.allergies ?? null,
    chronicConditions: input.chronicConditions ?? null,
    currentMedications: input.currentMedications ?? null,
    pastSurgeries: input.pastSurgeries ?? null,
    familyHistory: input.familyHistory ?? null,
    notes: input.notes ?? null,
    updatedById: actor.userId,
  };
  return db.$transaction(async (tx) => {
    const row = await tx.medicalHistory.upsert({
      where: { patientId: input.patientId },
      update: data,
      create: { ...data, clinicId: actor.clinicId, patientId: input.patientId },
      select: { id: true },
    });
    await audit(tx, actor, "medicalHistory.update", "Patient", input.patientId);
    return row;
  });
}

/** Patients the doctor has seen or will see, for the doctor's patient list. */
export async function listDoctorPatients(actor: ActorContext, q?: string) {
  assertCan(actor, "medical.view");
  const term = q?.trim();
  return db.patient.findMany({
    where: {
      clinicId: actor.clinicId,
      appointments: { some: { doctorId: actor.doctorProfileId ?? "__none__" } },
      ...(term
        ? { OR: [{ fullName: { contains: term } }, { patientCode: { contains: term.toUpperCase() } }, { mobile: { contains: term } }] }
        : {}),
    },
    select: {
      ...PATIENT_BASIC_SELECT,
      medicalHistory: { select: { allergies: true, chronicConditions: true } },
      appointments: {
        where: { doctorId: actor.doctorProfileId ?? "__none__" },
        select: { startsAt: true, status: true },
        orderBy: { startsAt: "desc" },
        take: 1,
      },
      _count: { select: { consultations: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
}

/** Full medical record of one patient for a doctor. Logged as a sensitive access. */
export async function getPatientMedicalRecord(actor: ActorContext, patientId: string) {
  await assertMedicalAccess(actor, patientId);
  const [patient, upcoming] = await Promise.all([
    db.patient.findUniqueOrThrow({
      where: { id: patientId },
      select: {
        ...PATIENT_BASIC_SELECT,
        medicalHistory: true,
        consultations: {
          where: { clinicId: actor.clinicId },
          select: {
            ...CONSULTATION_FIELDS,
            appointmentId: true,
            doctorId: true,
            doctor: { select: { user: { select: { name: true } } } },
            prescriptions: { select: PRESCRIPTION_SELECT, orderBy: { version: "desc" } },
          },
          orderBy: { startedAt: "desc" },
        },
      },
    }),
    db.appointment.findMany({
      where: { patientId, clinicId: actor.clinicId, startsAt: { gte: new Date() }, status: "BOOKED" },
      select: { id: true, startsAt: true, type: true, doctor: { select: { user: { select: { name: true } } } } },
      orderBy: { startsAt: "asc" },
      take: 5,
    }),
  ]);
  await audit(db, actor, "medicalRecord.view", "Patient", patientId);
  return { patient, upcoming };
}
