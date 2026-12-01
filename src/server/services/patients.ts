import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, textContains } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import { toDateKey } from "@/lib/time";
import { patientSchema, type patientFilterSchema } from "@/lib/validation/schemas";
import { actorUserId, assertCan, audit, type ActorContext } from "./context";

export const PATIENT_PAGE_SIZE = 15;

/**
 * Basic (non-medical) patient fields. Staff-facing queries must only ever use this select,
 * so diagnosis, notes and prescriptions can never leak into the Clinic Panel.
 */
export const PATIENT_BASIC_SELECT = {
  id: true,
  patientCode: true,
  fullName: true,
  dateOfBirth: true,
  ageYears: true,
  ageRecordedAt: true,
  gender: true,
  mobile: true,
  email: true,
  address: true,
  whatsappConsent: true,
  whatsappConsentAt: true,
  whatsappOptOutAt: true,
  heightCm: true,
  weightKg: true,
  visitType: true,
  nextFollowUpDate: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PatientSelect;

export type PatientBasic = Prisma.PatientGetPayload<{ select: typeof PATIENT_BASIC_SELECT }>;

type Filters = z.output<typeof patientFilterSchema>;

function whereFor(clinicId: string, f: Filters): Prisma.PatientWhereInput {
  const where: Prisma.PatientWhereInput = { clinicId };
  if (f.q) {
    const q = f.q.replace(/^\+91\s*/, "").replace(/\s+/g, " ");
    where.OR = [
      { fullName: textContains(q) },
      { mobile: { contains: q.replace(/\s/g, "") } },
      { patientCode: { contains: q.toUpperCase() } },
    ];
  }
  if (f.gender) where.gender = f.gender;
  if (f.consent) where.whatsappConsent = f.consent === "yes";
  return where;
}

export async function listPatients(actor: ActorContext, filters: Filters) {
  assertCan(actor, "patient.view");
  const page = filters.page ?? 1;
  const where = whereFor(actor.clinicId, filters);
  const [rows, total] = await Promise.all([
    db.patient.findMany({
      where,
      select: {
        ...PATIENT_BASIC_SELECT,
        appointments: {
          where: { status: "COMPLETED" },
          select: { startsAt: true },
          orderBy: { startsAt: "desc" },
          take: 1,
        },
        _count: { select: { appointments: true } },
        // Register columns: next follow-up date (no medical content) and any bill still to collect.
        consultations: {
          where: { status: "COMPLETED", followUpDate: { gte: toDateKey() } },
          select: { followUpDate: true },
          orderBy: { followUpDate: "asc" },
          take: 1,
        },
        invoices: {
          where: { status: { in: ["UNPAID", "PARTIALLY_PAID"] } },
          select: { id: true, total: true, amountPaid: true },
          orderBy: { issuedAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PATIENT_PAGE_SIZE,
      take: PATIENT_PAGE_SIZE,
    }),
    db.patient.count({ where }),
  ]);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / PATIENT_PAGE_SIZE)) };
}

/** Lightweight search used by patient pickers. */
export async function searchPatients(actor: ActorContext, q: string) {
  assertCan(actor, "patient.view");
  const term = q.trim();
  return db.patient.findMany({
    where: whereFor(actor.clinicId, { q: term || undefined }),
    select: { id: true, patientCode: true, fullName: true, mobile: true, gender: true },
    orderBy: term ? { fullName: "asc" } : { updatedAt: "desc" },
    take: 8,
  });
}

/** Patient profile for the Clinic Panel: basic details, appointment history and bill summary. No medical data. */
export async function getPatientForStaff(actor: ActorContext, patientId: string) {
  assertCan(actor, "patient.view");
  const patient = await db.patient.findFirst({
    where: { id: patientId, clinicId: actor.clinicId },
    select: {
      ...PATIENT_BASIC_SELECT,
      appointments: {
        select: {
          id: true,
          startsAt: true,
          endsAt: true,
          type: true,
          onlineMode: true,
          status: true,
          source: true,
          reason: true,
          doctor: { select: { id: true, specialization: true, user: { select: { name: true } } } },
        },
        orderBy: { startsAt: "desc" },
      },
      invoices: {
        select: { id: true, invoiceNumber: true, total: true, amountPaid: true, status: true, issuedAt: true },
        orderBy: { issuedAt: "desc" },
        take: 10,
      },
    },
  });
  if (!patient) throw notFound("Patient");
  return patient;
}

function ageFields(input: z.output<typeof patientSchema>) {
  return input.ageMode === "dob"
    ? { dateOfBirth: new Date(`${input.dateOfBirth}T00:00:00Z`), ageYears: null, ageRecordedAt: null }
    : { dateOfBirth: null, ageYears: input.ageYears!, ageRecordedAt: new Date() };
}

async function assertNotDuplicate(clinicId: string, fullName: string, mobile: string, exceptId?: string) {
  const sameMobile = await db.patient.findMany({
    where: { clinicId, mobile, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { fullName: true, patientCode: true },
  });
  const dup = sameMobile.find((p) => p.fullName.toLowerCase() === fullName.toLowerCase());
  if (dup) {
    throw conflict(`${dup.fullName} with this mobile number is already registered (${dup.patientCode}).`);
  }
}

/** Height, weight, visit type and next follow-up: only fields that were sent are written (edits keep the rest). */
function registerFields(input: z.output<typeof patientSchema>) {
  return {
    ...(input.heightCm !== undefined ? { heightCm: input.heightCm } : {}),
    ...(input.weightKg !== undefined ? { weightKg: input.weightKg } : {}),
    ...(input.visitType ? { visitType: input.visitType } : {}),
    ...(input.nextFollowUpDate !== undefined ? { nextFollowUpDate: input.nextFollowUpDate } : {}),
  };
}

export async function createPatient(actor: ActorContext, raw: unknown) {
  assertCan(actor, "patient.create");
  const input = patientSchema.parse(raw);
  await assertNotDuplicate(actor.clinicId, input.fullName, input.mobile);

  return db.$transaction(async (tx) => {
    // Atomic per-clinic counter gives sequential, human-friendly patient IDs.
    const clinic = await tx.clinic.update({
      where: { id: actor.clinicId },
      data: { patientSeq: { increment: 1 } },
      select: { code: true, patientSeq: true },
    });
    const patient = await tx.patient.create({
      data: {
        clinicId: actor.clinicId,
        patientCode: `${clinic.code}-${String(clinic.patientSeq).padStart(5, "0")}`,
        fullName: input.fullName,
        gender: input.gender,
        mobile: input.mobile,
        email: input.email ?? null,
        address: input.address ?? null,
        whatsappConsent: input.whatsappConsent,
        whatsappConsentAt: input.whatsappConsent ? new Date() : null,
        createdById: actorUserId(actor),
        ...ageFields(input),
        ...registerFields(input),
      },
      select: { id: true, patientCode: true, fullName: true, mobile: true },
    });
    await audit(tx, actor, "patient.create", "Patient", patient.id, { patientCode: patient.patientCode });
    return patient;
  });
}

export async function updatePatient(actor: ActorContext, patientId: string, raw: unknown) {
  assertCan(actor, "patient.update");
  const input = patientSchema.parse(raw);
  const existing = await db.patient.findFirst({
    where: { id: patientId, clinicId: actor.clinicId },
    select: { id: true, whatsappConsent: true },
  });
  if (!existing) throw notFound("Patient");
  await assertNotDuplicate(actor.clinicId, input.fullName, input.mobile, patientId);

  return db.$transaction(async (tx) => {
    const consentChanged = existing.whatsappConsent !== input.whatsappConsent;
    const patient = await tx.patient.update({
      where: { id: patientId },
      data: {
        fullName: input.fullName,
        gender: input.gender,
        mobile: input.mobile,
        email: input.email ?? null,
        address: input.address ?? null,
        whatsappConsent: input.whatsappConsent,
        ...(consentChanged ? { whatsappConsentAt: input.whatsappConsent ? new Date() : null } : {}),
        ...ageFields(input),
        ...registerFields(input),
      },
      select: { id: true, patientCode: true, fullName: true, mobile: true },
    });
    await audit(tx, actor, "patient.update", "Patient", patient.id, consentChanged ? { whatsappConsent: input.whatsappConsent } : undefined);
    return patient;
  });
}
