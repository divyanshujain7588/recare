import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { conflict, forbidden, notFound } from "@/lib/errors";
import { prescriptionDraftSchema, prescriptionIdSchema } from "@/lib/validation/schemas";
import { assertMedicalAccess } from "./consultations";
import { assertCan, audit, type ActorContext } from "./context";

/**
 * Prescription rules:
 * - Only the treating doctor writes prescriptions, and only for their own consultations.
 * - A consultation has at most one DRAFT at a time. Drafts can be edited or discarded.
 * - ISSUED prescriptions are immutable. A correction is a new DRAFT (version + 1) that, once issued,
 *   supersedes the previous issued version (status SUPERSEDED, linked through supersedesId).
 */

async function ownConsultation(actor: ActorContext, appointmentId: string) {
  assertCan(actor, "medical.write");
  const appt = await db.appointment.findFirst({
    where: { id: appointmentId, clinicId: actor.clinicId },
    select: { id: true, doctorId: true, patientId: true, consultation: { select: { id: true, followUpDate: true } } },
  });
  if (!appt) throw notFound("Appointment");
  if (appt.doctorId !== actor.doctorProfileId) throw forbidden("This appointment belongs to another doctor.");
  if (!appt.consultation) throw conflict("Start the consultation before writing a prescription.");
  return { appt, consultationId: appt.consultation.id };
}

async function ownPrescription(actor: ActorContext, prescriptionId: string) {
  assertCan(actor, "medical.write");
  const rx = await db.prescription.findFirst({
    where: { id: prescriptionId, clinicId: actor.clinicId },
    select: { id: true, status: true, version: true, doctorId: true, consultationId: true, patientId: true },
  });
  if (!rx) throw notFound("Prescription");
  if (rx.doctorId !== actor.doctorProfileId) throw forbidden("Only the prescribing doctor can change this prescription.");
  return rx;
}

/** Creates the consultation's draft, or replaces the contents of the existing draft. Issued versions are never touched. */
export async function savePrescriptionDraft(actor: ActorContext, raw: unknown) {
  const input = prescriptionDraftSchema.parse(raw);
  const { appt, consultationId } = await ownConsultation(actor, input.appointmentId);
  const fields = {
    advice: input.advice ?? null,
    followUpDate: input.followUpDate ?? null,
    followUpNotes: input.followUpNotes ?? null,
  };
  const items = input.items.map((it, i) => ({
    medicineName: it.medicineName,
    dosage: it.dosage,
    frequency: it.frequency,
    durationDays: it.durationDays,
    timing: it.timing ?? null,
    instructions: it.instructions ?? null,
    sortOrder: i,
  }));

  return db.$transaction(async (tx) => {
    const draft = await tx.prescription.findFirst({ where: { consultationId, status: "DRAFT" }, select: { id: true } });
    if (draft) {
      await tx.prescriptionItem.deleteMany({ where: { prescriptionId: draft.id } });
      // Conditional update: if the draft was issued in the meantime, nothing is overwritten.
      const res = await tx.prescription.updateMany({ where: { id: draft.id, status: "DRAFT" }, data: fields });
      if (res.count === 0) throw conflict("This prescription has been issued and can no longer be edited.");
      await tx.prescriptionItem.createMany({ data: items.map((it) => ({ ...it, prescriptionId: draft.id })) });
      await audit(tx, actor, "prescription.saveDraft", "Prescription", draft.id);
      return { id: draft.id };
    }
    const latest = await tx.prescription.findFirst({
      where: { consultationId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const created = await tx.prescription.create({
      data: {
        clinicId: actor.clinicId,
        consultationId,
        doctorId: appt.doctorId,
        patientId: appt.patientId,
        version: (latest?.version ?? 0) + 1,
        status: "DRAFT",
        ...fields,
        items: { create: items },
      },
      select: { id: true, version: true },
    });
    await audit(tx, actor, "prescription.createDraft", "Prescription", created.id, { version: created.version });
    return { id: created.id };
  });
}

export async function discardPrescriptionDraft(actor: ActorContext, raw: unknown) {
  const { prescriptionId } = prescriptionIdSchema.parse(raw);
  const rx = await ownPrescription(actor, prescriptionId);
  if (rx.status !== "DRAFT") throw conflict("Issued prescriptions cannot be deleted. Create a corrected version instead.");
  await db.$transaction(async (tx) => {
    await tx.prescription.delete({ where: { id: rx.id } });
    await audit(tx, actor, "prescription.discardDraft", "Prescription", rx.id);
  });
  return { id: rx.id };
}

/** DRAFT -> ISSUED. Any earlier issued version of the same consultation becomes SUPERSEDED. */
export async function issuePrescription(actor: ActorContext, raw: unknown) {
  const { prescriptionId } = prescriptionIdSchema.parse(raw);
  const rx = await ownPrescription(actor, prescriptionId);
  if (rx.status !== "DRAFT") throw conflict("This prescription has already been issued.");
  const itemCount = await db.prescriptionItem.count({ where: { prescriptionId: rx.id } });
  if (itemCount === 0) throw conflict("Add at least one medicine before issuing.");

  return db.$transaction(async (tx) => {
    const previous = await tx.prescription.findFirst({
      where: { consultationId: rx.consultationId, status: "ISSUED" },
      select: { id: true },
    });
    if (previous) await tx.prescription.update({ where: { id: previous.id }, data: { status: "SUPERSEDED" } });
    const res = await tx.prescription.updateMany({
      where: { id: rx.id, status: "DRAFT" },
      data: { status: "ISSUED", issuedAt: new Date(), supersedesId: previous?.id ?? null },
    });
    if (res.count === 0) throw conflict("This prescription has already been issued.");

    const consultation = await tx.consultation.findUniqueOrThrow({
      where: { id: rx.consultationId },
      select: { appointmentId: true, patient: { select: { whatsappConsent: true } }, doctor: { select: { user: { select: { name: true } } } } },
    });
    await tx.notification.create({
      data: {
        clinicId: actor.clinicId,
        patientId: rx.patientId,
        appointmentId: consultation.appointmentId,
        channel: "WHATSAPP",
        type: "PRESCRIPTION",
        status: consultation.patient.whatsappConsent ? "PENDING" : "SKIPPED",
        title: previous ? "Updated prescription" : "Your prescription",
        // The message body carries no medical details. The PDF is attached by the sender (future WhatsApp integration).
        body: `${consultation.doctor.user.name} has issued your prescription${previous ? " (corrected version)" : ""}.`,
      },
    });
    await audit(tx, actor, "prescription.issue", "Prescription", rx.id, {
      version: rx.version,
      supersedes: previous?.id ?? null,
    });
    return { id: rx.id, version: rx.version, superseded: previous?.id ?? null };
  });
}

/** Starts a correction: a new draft pre-filled from the current issued version. */
export async function revisePrescription(actor: ActorContext, raw: unknown) {
  const { prescriptionId } = prescriptionIdSchema.parse(raw);
  const rx = await ownPrescription(actor, prescriptionId);
  if (rx.status !== "ISSUED") throw conflict("Only the current issued version can be revised.");
  const existingDraft = await db.prescription.findFirst({
    where: { consultationId: rx.consultationId, status: "DRAFT" },
    select: { id: true },
  });
  if (existingDraft) return { id: existingDraft.id };
  const source = await db.prescription.findUniqueOrThrow({
    where: { id: rx.id },
    select: {
      advice: true,
      followUpDate: true,
      followUpNotes: true,
      items: { orderBy: { sortOrder: "asc" }, select: { medicineName: true, dosage: true, frequency: true, durationDays: true, timing: true, instructions: true, sortOrder: true } },
    },
  });
  return db.$transaction(async (tx) => {
    const latest = await tx.prescription.findFirst({ where: { consultationId: rx.consultationId }, orderBy: { version: "desc" }, select: { version: true } });
    const draft = await tx.prescription.create({
      data: {
        clinicId: actor.clinicId,
        consultationId: rx.consultationId,
        doctorId: rx.doctorId,
        patientId: rx.patientId,
        version: (latest?.version ?? rx.version) + 1,
        status: "DRAFT",
        advice: source.advice,
        followUpDate: source.followUpDate,
        followUpNotes: source.followUpNotes,
        items: { create: source.items },
      },
      select: { id: true, version: true },
    });
    await audit(tx, actor, "prescription.revise", "Prescription", draft.id, { from: rx.id });
    return { id: draft.id };
  });
}

export const PRESCRIPTION_PDF_SELECT = {
  id: true,
  version: true,
  status: true,
  advice: true,
  followUpDate: true,
  followUpNotes: true,
  issuedAt: true,
  patientId: true,
  items: { orderBy: { sortOrder: "asc" } },
  clinic: { select: { name: true, phone: true, email: true, addressLine: true, city: true, state: true, pincode: true } },
  doctor: { select: { specialization: true, qualification: true, registrationNumber: true, user: { select: { name: true } } } },
  patient: { select: { fullName: true, patientCode: true, gender: true, dateOfBirth: true, ageYears: true, ageRecordedAt: true, mobile: true } },
  consultation: {
    select: { diagnosis: true, bloodPressure: true, temperatureC: true, pulse: true, weightKg: true, startedAt: true },
  },
} satisfies Prisma.PrescriptionSelect;

export type PrescriptionPdfData = Prisma.PrescriptionGetPayload<{ select: typeof PRESCRIPTION_PDF_SELECT }>;

/** Doctors only, for patients they have access to. Issued or superseded versions only. Logged. */
export async function getPrescriptionForPdf(actor: ActorContext, prescriptionId: string): Promise<PrescriptionPdfData> {
  assertCan(actor, "medical.view");
  const rx = await db.prescription.findFirst({
    where: { id: prescriptionId, clinicId: actor.clinicId },
    select: PRESCRIPTION_PDF_SELECT,
  });
  if (!rx) throw notFound("Prescription");
  await assertMedicalAccess(actor, rx.patientId);
  if (rx.status === "DRAFT") throw conflict("Issue the prescription before downloading the PDF.");
  await audit(db, actor, "prescription.pdf", "Prescription", rx.id, { version: rx.version });
  return rx;
}

/** The doctor's own prescriptions (all versions), newest first. */
export async function listDoctorPrescriptions(actor: ActorContext, opts: { q?: string; status?: "DRAFT" | "ISSUED" | "SUPERSEDED" } = {}) {
  assertCan(actor, "medical.view");
  const term = opts.q?.trim();
  return db.prescription.findMany({
    where: {
      clinicId: actor.clinicId,
      doctorId: actor.doctorProfileId ?? "__none__",
      ...(opts.status ? { status: opts.status } : {}),
      ...(term ? { patient: { OR: [{ fullName: { contains: term } }, { patientCode: { contains: term.toUpperCase() } }] } } : {}),
    },
    select: {
      id: true,
      version: true,
      status: true,
      issuedAt: true,
      createdAt: true,
      patient: { select: { id: true, fullName: true, patientCode: true } },
      consultation: { select: { appointmentId: true, diagnosis: true } },
      _count: { select: { items: true } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });
}
