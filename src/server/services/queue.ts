import type { Prisma, QueueStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { can } from "@/lib/auth/permissions";
import { conflict, forbidden, isUniqueViolation, notFound } from "@/lib/errors";
import { appointmentStatusForQueue, nextQueueStatus } from "@/lib/scheduling";
import { dayRange, toDateKey } from "@/lib/time";
import { callNextSchema, checkInSchema, queueUpdateSchema, walkInSchema } from "@/lib/validation/schemas";
import { actorUserId, assertCan, audit, type ActorContext } from "./context";

type Tx = Prisma.TransactionClient;

const ENTRY_SELECT = {
  id: true,
  tokenNumber: true,
  status: true,
  checkedInAt: true,
  calledAt: true,
  completedAt: true,
  doctorId: true,
  patient: { select: { id: true, patientCode: true, fullName: true, mobile: true, gender: true } },
  doctor: { select: { id: true, specialization: true, user: { select: { name: true } } } },
  appointment: { select: { id: true, startsAt: true, type: true, source: true, onlineMode: true } },
} satisfies Prisma.QueueEntrySelect;

export type QueueEntryItem = Prisma.QueueEntryGetPayload<{ select: typeof ENTRY_SELECT }>;

/** Today's queue plus the appointments that are still waiting to be checked in. Doctors see only their own. */
export async function getTodayQueue(actor: ActorContext, opts: { doctorId?: string } = {}) {
  assertCan(actor, "queue.view");
  const today = toDateKey();
  const doctorId = actor.role === "DOCTOR" ? (actor.doctorProfileId ?? "__none__") : opts.doctorId;
  const { start, end } = dayRange(today);

  const [entries, pendingCheckIns] = await Promise.all([
    db.queueEntry.findMany({
      where: { clinicId: actor.clinicId, queueDate: today, ...(doctorId ? { doctorId } : {}) },
      select: ENTRY_SELECT,
      orderBy: [{ tokenNumber: "asc" }],
    }),
    db.appointment.findMany({
      where: {
        clinicId: actor.clinicId,
        status: "BOOKED",
        startsAt: { gte: start, lt: end },
        ...(doctorId ? { doctorId } : {}),
      },
      select: {
        id: true,
        startsAt: true,
        type: true,
        onlineMode: true,
        patient: { select: { id: true, patientCode: true, fullName: true } },
        doctor: { select: { id: true, user: { select: { name: true } } } },
      },
      orderBy: { startsAt: "asc" },
    }),
  ]);
  return { date: today, entries, pendingCheckIns };
}

/** Allocates the next token for a doctor's queue today. Retries on a concurrent insert. */
async function createEntry(
  actor: ActorContext,
  build: (tx: Tx) => Promise<{ doctorId: string; patientId: string; appointmentId: string }>,
) {
  const queueDate = toDateKey();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const target = await build(tx);
        const last = await tx.queueEntry.findFirst({
          where: { doctorId: target.doctorId, queueDate },
          orderBy: { tokenNumber: "desc" },
          select: { tokenNumber: true },
        });
        const entry = await tx.queueEntry.create({
          data: {
            clinicId: actor.clinicId,
            doctorId: target.doctorId,
            patientId: target.patientId,
            appointmentId: target.appointmentId,
            queueDate,
            tokenNumber: (last?.tokenNumber ?? 0) + 1,
            status: "WAITING",
          },
          select: { id: true, tokenNumber: true },
        });
        await audit(tx, actor, "queue.checkIn", "QueueEntry", entry.id, {
          appointmentId: target.appointmentId,
          token: entry.tokenNumber,
        });
        return entry;
      });
    } catch (err) {
      if (!isUniqueViolation(err) || attempt === 2) throw err;
    }
  }
  throw conflict("Could not allocate a token. Please try again.");
}

/** BOOKED -> CHECKED_IN (token issued) -> WAITING (in the doctor's queue), in one transaction. */
export async function checkIn(actor: ActorContext, raw: unknown) {
  assertCan(actor, "queue.manage");
  const { appointmentId } = checkInSchema.parse(raw);
  const appt = await db.appointment.findFirst({
    where: { id: appointmentId, clinicId: actor.clinicId },
    select: { id: true, status: true, startsAt: true, doctorId: true, patientId: true },
  });
  if (!appt) throw notFound("Appointment");
  if (toDateKey(appt.startsAt) !== toDateKey()) throw conflict("Only today's appointments can be checked in.");
  if (appt.status !== "BOOKED") throw conflict("This appointment is already checked in or closed.");

  return createEntry(actor, async (tx) => {
    // Conditional update guards against a double check-in from two screens.
    const res = await tx.appointment.updateMany({
      where: { id: appt.id, status: "BOOKED" },
      data: { status: "WAITING" },
    });
    if (res.count === 0) throw conflict("This appointment is already checked in.");
    return { doctorId: appt.doctorId, patientId: appt.patientId, appointmentId: appt.id };
  });
}

/** Walk-in: creates an appointment for "now" (no slot reservation) and checks the patient in. */
export async function checkInWalkIn(actor: ActorContext, raw: unknown) {
  assertCan(actor, "queue.manage");
  const input = walkInSchema.parse(raw);
  const [patient, doctor] = await Promise.all([
    db.patient.findFirst({ where: { id: input.patientId, clinicId: actor.clinicId }, select: { id: true } }),
    db.doctorProfile.findFirst({
      where: { id: input.doctorId, clinicId: actor.clinicId, user: { isActive: true } },
      select: { id: true, slotDurationMinutes: true },
    }),
  ]);
  if (!patient) throw notFound("Patient");
  if (!doctor) throw notFound("Doctor");
  if (await db.doctorLeave.findUnique({ where: { doctorId_date: { doctorId: doctor.id, date: toDateKey() } } })) {
    throw conflict("The doctor is on leave today.");
  }

  const { start, end } = dayRange(toDateKey());
  const existing = await db.queueEntry.findFirst({
    where: {
      clinicId: actor.clinicId,
      patientId: patient.id,
      doctorId: doctor.id,
      queueDate: toDateKey(),
      status: { in: ["WAITING", "IN_CONSULTATION", "SKIPPED"] },
    },
    select: { tokenNumber: true },
  });
  if (existing) throw conflict(`This patient is already in the queue (token ${existing.tokenNumber}).`);
  const bookedToday = await db.appointment.findFirst({
    where: { patientId: patient.id, doctorId: doctor.id, status: "BOOKED", startsAt: { gte: start, lt: end } },
    select: { id: true },
  });
  if (bookedToday) throw conflict("This patient has an appointment today. Check in that appointment instead.");

  return createEntry(actor, async (tx) => {
    const now = new Date();
    const appt = await tx.appointment.create({
      data: {
        clinicId: actor.clinicId,
        patientId: patient.id,
        doctorId: doctor.id,
        startsAt: now,
        endsAt: new Date(now.getTime() + doctor.slotDurationMinutes * 60_000),
        type: "IN_PERSON",
        status: "WAITING",
        source: "WALK_IN",
        reason: input.reason ?? null,
        createdById: actorUserId(actor),
      },
      select: { id: true },
    });
    return { doctorId: doctor.id, patientId: patient.id, appointmentId: appt.id };
  });
}

/**
 * Moves an appointment into consultation: queue entry (if any) and appointment become IN_CONSULTATION,
 * and a draft Consultation record is created. Shared by reception "send in", doctor "call next" and "start".
 */
export async function beginConsultation(
  tx: Tx,
  actor: ActorContext,
  appt: { id: string; doctorId: string; patientId: string; queueEntryId: string | null },
) {
  const busy = await tx.queueEntry.findFirst({
    where: { doctorId: appt.doctorId, queueDate: toDateKey(), status: "IN_CONSULTATION", NOT: { appointmentId: appt.id } },
    select: { tokenNumber: true },
  });
  if (busy) throw conflict(`The doctor is already seeing token ${busy.tokenNumber}. Complete that consultation first.`);
  const busyOnline = await tx.appointment.findFirst({
    where: { doctorId: appt.doctorId, status: "IN_CONSULTATION", id: { not: appt.id }, queueEntry: null },
    select: { patient: { select: { fullName: true } } },
  });
  if (busyOnline) throw conflict(`The doctor is in a consultation with ${busyOnline.patient.fullName}. Complete it first.`);

  const now = new Date();
  if (appt.queueEntryId) {
    await tx.queueEntry.update({ where: { id: appt.queueEntryId }, data: { status: "IN_CONSULTATION", calledAt: now } });
  }
  await tx.appointment.update({ where: { id: appt.id }, data: { status: "IN_CONSULTATION" } });
  await tx.consultation.upsert({
    where: { appointmentId: appt.id },
    update: {},
    create: {
      clinicId: actor.clinicId,
      appointmentId: appt.id,
      doctorId: appt.doctorId,
      patientId: appt.patientId,
      status: "IN_PROGRESS",
      startedAt: now,
    },
  });
}

async function applyStatus(tx: Tx, entry: { id: string; appointmentId: string | null }, status: QueueStatus) {
  const now = new Date();
  await tx.queueEntry.update({
    where: { id: entry.id },
    data: { status, ...(status === "COMPLETED" ? { completedAt: now } : {}) },
  });
  if (entry.appointmentId) {
    await tx.appointment.update({ where: { id: entry.appointmentId }, data: { status: appointmentStatusForQueue(status) } });
  }
}

/** Reception queue actions. Completing a consultation is the doctor's job (see consultations service). */
export async function updateQueueEntry(actor: ActorContext, raw: unknown) {
  assertCan(actor, "queue.manage");
  const { entryId, action } = queueUpdateSchema.parse(raw);
  if (action === "complete") throw forbidden("Only the doctor can complete a consultation.");
  const entry = await db.queueEntry.findFirst({
    where: { id: entryId, clinicId: actor.clinicId },
    select: { id: true, status: true, doctorId: true, patientId: true, queueDate: true, appointmentId: true, tokenNumber: true },
  });
  if (!entry) throw notFound("Queue entry");
  const next = nextQueueStatus(entry.status, action);
  if (!next) throw conflict("This action is not allowed for the patient's current queue status.");

  return db.$transaction(async (tx) => {
    if (next === "IN_CONSULTATION") {
      if (!entry.appointmentId) throw conflict("This queue entry has no appointment.");
      await beginConsultation(tx, actor, {
        id: entry.appointmentId,
        doctorId: entry.doctorId,
        patientId: entry.patientId,
        queueEntryId: entry.id,
      });
    } else {
      await applyStatus(tx, entry, next);
    }
    await audit(tx, actor, `queue.${action}`, "QueueEntry", entry.id, { token: entry.tokenNumber, status: next });
    return { id: entry.id, status: next };
  });
}

/**
 * Calls the next waiting token into consultation. Reception may call for any doctor;
 * a doctor may only call their own queue. The current consultation must be completed first.
 */
export async function callNext(actor: ActorContext, raw: unknown) {
  const { doctorId } = callNextSchema.parse(raw);
  if (actor.role === "DOCTOR") {
    assertCan(actor, "queue.doctor");
    if (doctorId !== actor.doctorProfileId) throw forbidden("You can only call patients from your own queue.");
  } else if (!can(actor.role, "queue.manage")) {
    throw forbidden();
  }
  const doctor = await db.doctorProfile.findFirst({ where: { id: doctorId, clinicId: actor.clinicId }, select: { id: true } });
  if (!doctor) throw notFound("Doctor");
  const queueDate = toDateKey();

  return db.$transaction(async (tx) => {
    const next = await tx.queueEntry.findFirst({
      where: { doctorId, queueDate, status: "WAITING" },
      orderBy: { tokenNumber: "asc" },
      select: { id: true, appointmentId: true, patientId: true, tokenNumber: true, patient: { select: { fullName: true } } },
    });
    if (!next || !next.appointmentId) throw conflict("No patients are waiting.");
    await beginConsultation(tx, actor, { id: next.appointmentId, doctorId, patientId: next.patientId, queueEntryId: next.id });
    await audit(tx, actor, "queue.callNext", "QueueEntry", next.id, { token: next.tokenNumber });
    return { tokenNumber: next.tokenNumber, appointmentId: next.appointmentId, patientName: next.patient.fullName };
  });
}
