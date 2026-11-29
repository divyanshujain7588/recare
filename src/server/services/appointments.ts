import type { AppointmentStatus, NotificationType, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AppError, conflict, forbidden, isUniqueViolation, notFound } from "@/lib/errors";
import { ACTIVE_APPOINTMENT_STATUSES, generateSlotTimes, slotKeyFor } from "@/lib/scheduling";
import { clinicDateTime, dayRange, formatDateTime, toDateKey } from "@/lib/time";
import {
  appointmentCancelSchema,
  appointmentCreateSchema,
  appointmentIdSchema,
  appointmentRescheduleSchema,
  meetingLinkSchema,
  slotQuerySchema,
} from "@/lib/validation/schemas";
import { isOnLeave, windowsOn } from "./availability";
import { assertCan, audit, type ActorContext } from "./context";

type Tx = Prisma.TransactionClient;

export const APPOINTMENT_LIST_SELECT = {
  id: true,
  startsAt: true,
  endsAt: true,
  type: true,
  status: true,
  source: true,
  reason: true,
  onlineMode: true,
  meetingLink: true,
  followUpOfId: true,
  patient: { select: { id: true, patientCode: true, fullName: true, mobile: true } },
  doctor: { select: { id: true, specialization: true, user: { select: { name: true } } } },
  queueEntry: { select: { tokenNumber: true, status: true } },
  invoice: { select: { id: true, status: true } },
} satisfies Prisma.AppointmentSelect;

export type AppointmentListItem = Prisma.AppointmentGetPayload<{ select: typeof APPOINTMENT_LIST_SELECT }>;

export async function listDoctors(actor: ActorContext) {
  assertCan(actor, "appointment.view");
  return db.doctorProfile.findMany({
    where: { clinicId: actor.clinicId, user: { isActive: true } },
    select: {
      id: true,
      specialization: true,
      slotDurationMinutes: true,
      consultationFee: true,
      isAvailableOnline: true,
      user: { select: { name: true } },
    },
    orderBy: { user: { name: "asc" } },
  });
}

export async function listAppointments(
  actor: ActorContext,
  opts: { from: string; to: string; doctorId?: string; status?: AppointmentStatus; patientId?: string },
) {
  assertCan(actor, "appointment.view");
  const where: Prisma.AppointmentWhereInput = {
    clinicId: actor.clinicId,
    startsAt: { gte: dayRange(opts.from).start, lt: dayRange(opts.to).end },
  };
  // Doctors only see their own appointments.
  if (actor.role === "DOCTOR") where.doctorId = actor.doctorProfileId ?? "__none__";
  else if (opts.doctorId) where.doctorId = opts.doctorId;
  if (opts.status) where.status = opts.status;
  if (opts.patientId) where.patientId = opts.patientId;
  return db.appointment.findMany({ where, select: APPOINTMENT_LIST_SELECT, orderBy: { startsAt: "asc" } });
}

async function loadDoctor(clinicId: string, doctorId: string, client: Tx | typeof db = db) {
  const doctor = await client.doctorProfile.findFirst({
    where: { id: doctorId, clinicId, user: { isActive: true } },
    select: { id: true, slotDurationMinutes: true, isAvailableOnline: true, user: { select: { name: true } } },
  });
  if (!doctor) throw notFound("Doctor");
  return doctor;
}

export type Slot = { time: string; available: boolean; reason?: "booked" | "past" };
export type SlotResult = { slots: Slot[]; onLeave: boolean };

/** Slots for one doctor on one day (respects working hours, breaks and leave); booked and past slots are marked. */
export async function getAvailableSlots(actor: ActorContext, raw: unknown): Promise<SlotResult> {
  assertCan(actor, "appointment.view");
  const q = slotQuerySchema.parse(raw);
  const doctor = await loadDoctor(actor.clinicId, q.doctorId);
  if (await isOnLeave(db, doctor.id, q.date)) return { slots: [], onLeave: true };
  const times = generateSlotTimes(await windowsOn(db, doctor.id, q.date), doctor.slotDurationMinutes);
  if (times.length === 0) return { slots: [], onLeave: false };

  const { start, end } = dayRange(q.date);
  const booked = await db.appointment.findMany({
    where: {
      doctorId: doctor.id,
      status: { in: ACTIVE_APPOINTMENT_STATUSES },
      startsAt: { lt: end },
      endsAt: { gt: start },
      ...(q.excludeAppointmentId ? { id: { not: q.excludeAppointmentId } } : {}),
    },
    select: { startsAt: true, endsAt: true },
  });
  const now = new Date();
  const slots: Slot[] = times.map((time) => {
    const s = clinicDateTime(q.date, time);
    const e = new Date(s.getTime() + doctor.slotDurationMinutes * 60_000);
    if (s <= now) return { time, available: false, reason: "past" };
    if (booked.some((b) => b.startsAt < e && s < b.endsAt)) return { time, available: false, reason: "booked" };
    return { time, available: true };
  });
  return { slots, onLeave: false };
}

/**
 * Validates that a doctor/patient/date/time combination can be booked.
 * Runs inside the booking transaction; the unique slotKey is the final guard against races.
 */
async function validateBooking(
  tx: Tx,
  actor: ActorContext,
  args: { doctorId: string; patientId: string; date: string; time: string; excludeAppointmentId?: string },
) {
  const doctor = await loadDoctor(actor.clinicId, args.doctorId, tx);
  if (await isOnLeave(tx, doctor.id, args.date)) {
    throw new AppError("VALIDATION", `${doctor.user.name} is on leave on this day.`, { date: "Choose another date" });
  }
  const validTimes = generateSlotTimes(await windowsOn(tx, doctor.id, args.date), doctor.slotDurationMinutes);
  if (!validTimes.includes(args.time)) {
    throw new AppError("VALIDATION", `${doctor.user.name} is not available at this time.`, {
      time: "Choose one of the available slots",
    });
  }
  const startsAt = clinicDateTime(args.date, args.time);
  const endsAt = new Date(startsAt.getTime() + doctor.slotDurationMinutes * 60_000);
  if (startsAt <= new Date()) {
    throw new AppError("VALIDATION", "This slot is in the past.", { time: "Choose a future slot" });
  }

  const exclude = args.excludeAppointmentId ? { id: { not: args.excludeAppointmentId } } : {};
  const overlap = { status: { in: ACTIVE_APPOINTMENT_STATUSES }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...exclude };
  const doctorClash = await tx.appointment.findFirst({ where: { doctorId: doctor.id, ...overlap }, select: { id: true } });
  if (doctorClash) throw conflict("This slot has just been booked. Please choose another slot.");
  const patientClash = await tx.appointment.findFirst({ where: { patientId: args.patientId, ...overlap }, select: { id: true } });
  if (patientClash) throw conflict("This patient already has another appointment at this time.");

  return { doctor, startsAt, endsAt };
}

export async function notifyPatient(
  tx: Tx,
  actor: ActorContext,
  args: { patientId: string; appointmentId: string; type: NotificationType; title: string; body: string },
) {
  const patient = await tx.patient.findUniqueOrThrow({ where: { id: args.patientId }, select: { whatsappConsent: true } });
  // No real WhatsApp API yet. Messages are queued (or skipped without consent) for a future sender.
  await tx.notification.create({
    data: {
      clinicId: actor.clinicId,
      patientId: args.patientId,
      appointmentId: args.appointmentId,
      channel: "WHATSAPP",
      type: args.type,
      status: patient.whatsappConsent ? "PENDING" : "SKIPPED",
      title: args.title,
      body: args.body,
    },
  });
}

function rethrowSlotRace(err: unknown): never {
  if (isUniqueViolation(err)) throw conflict("This slot has just been booked. Please choose another slot.");
  throw err;
}

const MODE_LABEL = { AUDIO: "audio", VIDEO: "video", CHAT: "chat" } as const;

export async function createAppointment(actor: ActorContext, raw: unknown) {
  assertCan(actor, "appointment.manage");
  const input = appointmentCreateSchema.parse(raw);
  const patient = await db.patient.findFirst({
    where: { id: input.patientId, clinicId: actor.clinicId },
    select: { id: true, fullName: true },
  });
  if (!patient) throw notFound("Patient");
  if (input.followUpOfId) {
    const original = await db.appointment.findFirst({
      where: { id: input.followUpOfId, clinicId: actor.clinicId, patientId: patient.id, status: "COMPLETED" },
      select: { id: true },
    });
    if (!original) throw notFound("Original visit");
  }

  try {
    return await db.$transaction(async (tx) => {
      const { doctor, startsAt, endsAt } = await validateBooking(tx, actor, input);
      if (input.type === "ONLINE" && !doctor.isAvailableOnline) {
        throw new AppError("VALIDATION", `${doctor.user.name} does not take online consultations.`, { type: "Choose in-person" });
      }
      const online = input.type === "ONLINE";
      const appt = await tx.appointment.create({
        data: {
          clinicId: actor.clinicId,
          patientId: patient.id,
          doctorId: doctor.id,
          startsAt,
          endsAt,
          type: input.type,
          onlineMode: online ? input.onlineMode : null,
          meetingLink: online ? (input.meetingLink ?? null) : null,
          reason: input.reason ?? null,
          followUpOfId: input.followUpOfId ?? null,
          source: "CLINIC",
          slotKey: slotKeyFor(doctor.id, startsAt),
          createdById: actor.userId,
        },
        select: { id: true, startsAt: true },
      });
      const kind = online ? `online ${MODE_LABEL[input.onlineMode!]}` : "clinic";
      await notifyPatient(tx, actor, {
        patientId: patient.id,
        appointmentId: appt.id,
        type: input.followUpOfId ? "FOLLOW_UP" : "APPOINTMENT_CONFIRMATION",
        title: input.followUpOfId ? "Follow-up booked" : "Appointment confirmed",
        body: `Your ${kind} appointment with ${doctor.user.name} is confirmed for ${formatDateTime(startsAt)}.`,
      });
      await audit(tx, actor, input.followUpOfId ? "appointment.followUp.create" : "appointment.create", "Appointment", appt.id, {
        doctorId: doctor.id,
        startsAt: startsAt.toISOString(),
        type: input.type,
      });
      return appt;
    });
  } catch (err) {
    rethrowSlotRace(err);
  }
}

export async function rescheduleAppointment(actor: ActorContext, raw: unknown) {
  assertCan(actor, "appointment.manage");
  const input = appointmentRescheduleSchema.parse(raw);
  const appt = await db.appointment.findFirst({
    where: { id: input.appointmentId, clinicId: actor.clinicId },
    select: { id: true, status: true, doctorId: true, patientId: true, type: true, startsAt: true },
  });
  if (!appt) throw notFound("Appointment");
  if (appt.status !== "BOOKED") throw conflict("Only booked appointments that have not started can be rescheduled.");

  try {
    return await db.$transaction(async (tx) => {
      const { doctor, startsAt, endsAt } = await validateBooking(tx, actor, {
        doctorId: appt.doctorId,
        patientId: appt.patientId,
        date: input.date,
        time: input.time,
        excludeAppointmentId: appt.id,
      });
      const updated = await tx.appointment.update({
        where: { id: appt.id },
        data: { startsAt, endsAt, slotKey: slotKeyFor(doctor.id, startsAt) },
        select: { id: true, startsAt: true },
      });
      await notifyPatient(tx, actor, {
        patientId: appt.patientId,
        appointmentId: appt.id,
        type: "APPOINTMENT_RESCHEDULED",
        title: "Appointment rescheduled",
        body: `Your appointment with ${doctor.user.name} has been moved to ${formatDateTime(startsAt)}.`,
      });
      await audit(tx, actor, "appointment.reschedule", "Appointment", appt.id, {
        from: appt.startsAt.toISOString(),
        to: startsAt.toISOString(),
      });
      return updated;
    });
  } catch (err) {
    rethrowSlotRace(err);
  }
}

export async function cancelAppointment(actor: ActorContext, raw: unknown) {
  assertCan(actor, "appointment.manage");
  const input = appointmentCancelSchema.parse(raw);
  const appt = await db.appointment.findFirst({
    where: { id: input.appointmentId, clinicId: actor.clinicId },
    select: {
      id: true,
      status: true,
      patientId: true,
      startsAt: true,
      doctor: { select: { user: { select: { name: true } } } },
      queueEntry: { select: { id: true, status: true } },
    },
  });
  if (!appt) throw notFound("Appointment");
  if (!["BOOKED", "CHECKED_IN", "WAITING"].includes(appt.status)) {
    throw conflict("This appointment can no longer be cancelled.");
  }

  return db.$transaction(async (tx) => {
    // Clearing slotKey frees the slot for a new booking.
    await tx.appointment.update({
      where: { id: appt.id },
      data: { status: "CANCELLED", slotKey: null, cancelledAt: new Date(), cancelReason: input.reason ?? null },
    });
    if (appt.queueEntry && (appt.queueEntry.status === "WAITING" || appt.queueEntry.status === "SKIPPED")) {
      await tx.queueEntry.update({ where: { id: appt.queueEntry.id }, data: { status: "CANCELLED" } });
    }
    await notifyPatient(tx, actor, {
      patientId: appt.patientId,
      appointmentId: appt.id,
      type: "APPOINTMENT_CANCELLED",
      title: "Appointment cancelled",
      body: `Your appointment with ${appt.doctor.user.name} on ${formatDateTime(appt.startsAt)} has been cancelled.`,
    });
    await audit(tx, actor, "appointment.cancel", "Appointment", appt.id, { reason: input.reason ?? null });
    return { id: appt.id };
  });
}

/** Marks a booked appointment whose time has passed as a no-show. */
export async function markNoShow(actor: ActorContext, raw: unknown) {
  assertCan(actor, "appointment.manage");
  const { appointmentId } = appointmentIdSchema.parse(raw);
  const appt = await db.appointment.findFirst({
    where: { id: appointmentId, clinicId: actor.clinicId },
    select: { id: true, status: true, startsAt: true },
  });
  if (!appt) throw notFound("Appointment");
  if (appt.status !== "BOOKED") throw conflict("Only booked appointments can be marked as no-show.");
  if (appt.startsAt > new Date()) throw conflict("The appointment time has not passed yet.");
  return db.$transaction(async (tx) => {
    await tx.appointment.update({ where: { id: appt.id }, data: { status: "NO_SHOW" } });
    await audit(tx, actor, "appointment.noShow", "Appointment", appt.id);
    return { id: appt.id };
  });
}

/** Sets the meeting link of an online appointment. Reception, or the appointment's own doctor. */
export async function setMeetingLink(actor: ActorContext, raw: unknown) {
  const input = meetingLinkSchema.parse(raw);
  const appt = await db.appointment.findFirst({
    where: { id: input.appointmentId, clinicId: actor.clinicId },
    select: { id: true, type: true, doctorId: true, status: true },
  });
  if (!appt) throw notFound("Appointment");
  const isOwnDoctor = actor.role === "DOCTOR" && actor.doctorProfileId === appt.doctorId;
  if (!isOwnDoctor) assertCan(actor, "appointment.manage");
  if (actor.role === "DOCTOR" && !isOwnDoctor) throw forbidden();
  if (appt.type !== "ONLINE") throw conflict("Only online appointments have a meeting link.");
  if (appt.status === "COMPLETED" || appt.status === "CANCELLED") throw conflict("This appointment is closed.");
  return db.$transaction(async (tx) => {
    await tx.appointment.update({ where: { id: appt.id }, data: { meetingLink: input.meetingLink ?? null } });
    await audit(tx, actor, "appointment.meetingLink", "Appointment", appt.id);
    return { id: appt.id };
  });
}

/** Today's key, exposed for pages that need a default date. */
export const todayKey = () => toDateKey(new Date());
