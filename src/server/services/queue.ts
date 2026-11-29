import type { Prisma, QueueStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { conflict, isUniqueViolation, notFound } from "@/lib/errors";
import { appointmentStatusForQueue, nextQueueStatus } from "@/lib/scheduling";
import { dayRange, toDateKey } from "@/lib/time";
import { callNextSchema, checkInSchema, queueUpdateSchema, walkInSchema } from "@/lib/validation/schemas";
import { assertCan, audit, type ActorContext } from "./context";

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
  appointment: { select: { id: true, startsAt: true, type: true, source: true } },
} satisfies Prisma.QueueEntrySelect;

export type QueueEntryItem = Prisma.QueueEntryGetPayload<{ select: typeof ENTRY_SELECT }>;

/** Today's queue plus the appointments that are still waiting to be checked in. */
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
        status: "SCHEDULED",
        startsAt: { gte: start, lt: end },
        ...(doctorId ? { doctorId } : {}),
      },
      select: {
        id: true,
        startsAt: true,
        type: true,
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

export async function checkIn(actor: ActorContext, raw: unknown) {
  assertCan(actor, "queue.manage");
  const { appointmentId } = checkInSchema.parse(raw);
  const appt = await db.appointment.findFirst({
    where: { id: appointmentId, clinicId: actor.clinicId },
    select: { id: true, status: true, startsAt: true, doctorId: true, patientId: true },
  });
  if (!appt) throw notFound("Appointment");
  if (toDateKey(appt.startsAt) !== toDateKey()) throw conflict("Only today's appointments can be checked in.");
  if (appt.status !== "SCHEDULED") throw conflict("This appointment is already checked in or closed.");

  return createEntry(actor, async (tx) => {
    // Conditional update guards against a double check-in from two screens.
    const res = await tx.appointment.updateMany({
      where: { id: appt.id, status: "SCHEDULED" },
      data: { status: "CHECKED_IN" },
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
  const scheduledToday = await db.appointment.findFirst({
    where: { patientId: patient.id, doctorId: doctor.id, status: "SCHEDULED", startsAt: { gte: start, lt: end } },
    select: { id: true },
  });
  if (scheduledToday) throw conflict("This patient has an appointment today. Check in that appointment instead.");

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
        status: "CHECKED_IN",
        source: "WALK_IN",
        reason: input.reason ?? null,
        createdById: actor.userId,
      },
      select: { id: true },
    });
    return { doctorId: doctor.id, patientId: patient.id, appointmentId: appt.id };
  });
}

async function applyStatus(tx: Tx, entry: { id: string; appointmentId: string | null }, status: QueueStatus) {
  const now = new Date();
  await tx.queueEntry.update({
    where: { id: entry.id },
    data: {
      status,
      ...(status === "IN_CONSULTATION" ? { calledAt: now } : {}),
      ...(status === "COMPLETED" ? { completedAt: now } : {}),
    },
  });
  if (entry.appointmentId) {
    await tx.appointment.update({
      where: { id: entry.appointmentId },
      data: { status: appointmentStatusForQueue(status) },
    });
  }
}

export async function updateQueueEntry(actor: ActorContext, raw: unknown) {
  assertCan(actor, "queue.manage");
  const { entryId, action } = queueUpdateSchema.parse(raw);
  const entry = await db.queueEntry.findFirst({
    where: { id: entryId, clinicId: actor.clinicId },
    select: { id: true, status: true, doctorId: true, queueDate: true, appointmentId: true, tokenNumber: true },
  });
  if (!entry) throw notFound("Queue entry");
  const next = nextQueueStatus(entry.status, action);
  if (!next) throw conflict("This action is not allowed for the patient's current queue status.");

  return db.$transaction(async (tx) => {
    if (next === "IN_CONSULTATION") {
      const busy = await tx.queueEntry.findFirst({
        where: { doctorId: entry.doctorId, queueDate: entry.queueDate, status: "IN_CONSULTATION" },
        select: { tokenNumber: true },
      });
      if (busy) throw conflict(`The doctor is already seeing token ${busy.tokenNumber}. Complete it first.`);
    }
    await applyStatus(tx, entry, next);
    await audit(tx, actor, `queue.${action}`, "QueueEntry", entry.id, { token: entry.tokenNumber, status: next });
    return { id: entry.id, status: next };
  });
}

/** Completes the current patient (if any) and calls the next waiting token. */
export async function callNext(actor: ActorContext, raw: unknown) {
  assertCan(actor, "queue.manage");
  const { doctorId } = callNextSchema.parse(raw);
  const doctor = await db.doctorProfile.findFirst({ where: { id: doctorId, clinicId: actor.clinicId }, select: { id: true } });
  if (!doctor) throw notFound("Doctor");
  const queueDate = toDateKey();

  return db.$transaction(async (tx) => {
    const current = await tx.queueEntry.findFirst({
      where: { doctorId, queueDate, status: "IN_CONSULTATION" },
      select: { id: true, appointmentId: true },
    });
    const next = await tx.queueEntry.findFirst({
      where: { doctorId, queueDate, status: "WAITING" },
      orderBy: { tokenNumber: "asc" },
      select: { id: true, appointmentId: true, tokenNumber: true },
    });
    if (!next) throw conflict(current ? "No more patients waiting. Complete the current patient when done." : "No patients are waiting.");
    if (current) await applyStatus(tx, current, "COMPLETED");
    await applyStatus(tx, next, "IN_CONSULTATION");
    await audit(tx, actor, "queue.callNext", "QueueEntry", next.id, { token: next.tokenNumber });
    return { tokenNumber: next.tokenNumber };
  });
}
