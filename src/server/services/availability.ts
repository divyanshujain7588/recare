import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { conflict, forbidden, isUniqueViolation, notFound } from "@/lib/errors";
import { dayFromWindows, generateSlotTimes, windowsForDay, type DaySchedule, type TimeWindow } from "@/lib/scheduling";
import { addDays, dayOfWeek, dayRange, toDateKey, toTimeKey } from "@/lib/time";
import { availabilitySchema, leaveCreateSchema, leaveDeleteSchema } from "@/lib/validation/schemas";
import { assertCan, audit, type ActorContext } from "./context";

type Client = Prisma.TransactionClient | typeof db;

/** Doctors manage their own schedule; a Clinic Admin can manage any doctor in the clinic. */
async function resolveDoctorId(actor: ActorContext, requested?: string): Promise<string> {
  assertCan(actor, "availability.manage");
  if (actor.role === "DOCTOR") {
    if (!actor.doctorProfileId) throw forbidden();
    if (requested && requested !== actor.doctorProfileId) throw forbidden("Doctors can only change their own schedule.");
    return actor.doctorProfileId;
  }
  if (!requested) throw notFound("Doctor");
  const doc = await db.doctorProfile.findFirst({ where: { id: requested, clinicId: actor.clinicId }, select: { id: true } });
  if (!doc) throw notFound("Doctor");
  return doc.id;
}

export async function isOnLeave(client: Client, doctorId: string, date: string): Promise<boolean> {
  const leave = await client.doctorLeave.findUnique({ where: { doctorId_date: { doctorId, date } }, select: { id: true } });
  return !!leave;
}

/** Working windows for a doctor on a date, or [] when not working / on leave. */
export async function windowsOn(client: Client, doctorId: string, date: string): Promise<TimeWindow[]> {
  if (await isOnLeave(client, doctorId, date)) return [];
  return client.doctorAvailability.findMany({
    where: { doctorId, dayOfWeek: dayOfWeek(date), isActive: true },
    select: { startTime: true, endTime: true },
  });
}

export async function getAvailability(actor: ActorContext, doctorId?: string) {
  const id = await resolveDoctorId(actor, doctorId);
  const doctor = await db.doctorProfile.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      slotDurationMinutes: true,
      isAvailableOnline: true,
      user: { select: { name: true } },
      availability: { where: { isActive: true }, select: { dayOfWeek: true, startTime: true, endTime: true } },
      leaves: {
        where: { date: { gte: toDateKey() } },
        select: { id: true, date: true, reason: true },
        orderBy: { date: "asc" },
      },
    },
  });
  const days: DaySchedule[] = [0, 1, 2, 3, 4, 5, 6].map((dow) =>
    dayFromWindows(
      dow,
      doctor.availability.filter((a) => a.dayOfWeek === dow),
    ),
  );
  return { doctor, days };
}

/** Next 7 days of slot counts, so the doctor can see the effect of their schedule. */
export async function getSlotPreview(actor: ActorContext, doctorId?: string) {
  const id = await resolveDoctorId(actor, doctorId);
  const doctor = await db.doctorProfile.findUniqueOrThrow({ where: { id }, select: { slotDurationMinutes: true } });
  const today = toDateKey();
  const { start } = dayRange(today);
  const { end } = dayRange(addDays(today, 6));
  const booked = await db.appointment.findMany({
    where: { doctorId: id, startsAt: { gte: start, lt: end }, status: { notIn: ["CANCELLED", "NO_SHOW"] } },
    select: { startsAt: true },
  });
  const out = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    const leave = await isOnLeave(db, id, date);
    const windows = leave ? [] : await windowsOn(db, id, date);
    const slots = generateSlotTimes(windows, doctor.slotDurationMinutes);
    const bookedCount = booked.filter((b) => toDateKey(b.startsAt) === date).length;
    out.push({ date, onLeave: leave, windows, totalSlots: slots.length, booked: bookedCount });
  }
  return out;
}

export async function updateAvailability(actor: ActorContext, raw: unknown) {
  const input = availabilitySchema.parse(raw);
  const doctorId = await resolveDoctorId(actor, input.doctorId);

  const result = await db.$transaction(async (tx) => {
    await tx.doctorProfile.update({
      where: { id: doctorId },
      data: { slotDurationMinutes: input.slotDurationMinutes, isAvailableOnline: input.isAvailableOnline },
    });
    await tx.doctorAvailability.deleteMany({ where: { doctorId } });
    const rows = input.days
      .filter((d) => d.working)
      .flatMap((d) => windowsForDay(d).map((w) => ({ clinicId: actor.clinicId, doctorId, dayOfWeek: d.dayOfWeek, ...w })));
    if (rows.length) await tx.doctorAvailability.createMany({ data: rows });

    // Existing bookings are kept. Report how many now fall outside the new hours so they can be rescheduled.
    const upcoming = await tx.appointment.findMany({
      where: { doctorId, status: "BOOKED", startsAt: { gte: new Date() } },
      select: { startsAt: true, endsAt: true },
    });
    const outside = upcoming.filter((a) => {
      const date = toDateKey(a.startsAt);
      const t = toTimeKey(a.startsAt);
      const e = toTimeKey(a.endsAt);
      return !rows.some((r) => r.dayOfWeek === dayOfWeek(date) && r.startTime <= t && (e <= r.endTime || e === "00:00"));
    }).length;
    await audit(tx, actor, "availability.update", "DoctorProfile", doctorId, {
      slotDurationMinutes: input.slotDurationMinutes,
      workingDays: input.days.filter((d) => d.working).length,
    });
    return { outsideHours: outside };
  });
  return result;
}

export async function addLeave(actor: ActorContext, raw: unknown) {
  const input = leaveCreateSchema.parse(raw);
  const doctorId = await resolveDoctorId(actor, input.doctorId);
  if (input.date < toDateKey()) throw conflict("Leave cannot be added for a past date.");

  const { start, end } = dayRange(input.date);
  const active = await db.appointment.count({
    where: { doctorId, startsAt: { gte: start, lt: end }, status: { in: ["BOOKED", "CHECKED_IN", "WAITING", "IN_CONSULTATION"] } },
  });
  if (active > 0) {
    throw conflict(`There ${active === 1 ? "is 1 appointment" : `are ${active} appointments`} on this day. Ask reception to reschedule or cancel first.`);
  }
  try {
    return await db.$transaction(async (tx) => {
      const leave = await tx.doctorLeave.create({
        data: { clinicId: actor.clinicId, doctorId, date: input.date, reason: input.reason ?? null },
        select: { id: true, date: true },
      });
      await audit(tx, actor, "availability.leave.add", "DoctorLeave", leave.id, { date: input.date });
      return leave;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("Leave is already marked for this date.");
    throw err;
  }
}

export async function removeLeave(actor: ActorContext, raw: unknown) {
  const { leaveId } = leaveDeleteSchema.parse(raw);
  const leave = await db.doctorLeave.findFirst({ where: { id: leaveId, clinicId: actor.clinicId }, select: { id: true, doctorId: true, date: true } });
  if (!leave) throw notFound("Leave");
  await resolveDoctorId(actor, leave.doctorId);
  await db.$transaction(async (tx) => {
    await tx.doctorLeave.delete({ where: { id: leave.id } });
    await audit(tx, actor, "availability.leave.remove", "DoctorLeave", leave.id, { date: leave.date });
  });
  return { id: leave.id };
}

/** Per-doctor, per-day working hours or leave, for the reception calendar. */
export async function getScheduleOverview(actor: ActorContext, opts: { from: string; days: number; doctorIds: string[] }) {
  assertCan(actor, "appointment.view");
  const dates = Array.from({ length: opts.days }, (_, i) => addDays(opts.from, i));
  const doctors = await db.doctorProfile.findMany({
    where: { clinicId: actor.clinicId, id: { in: opts.doctorIds } },
    select: {
      id: true,
      availability: { where: { isActive: true }, select: { dayOfWeek: true, startTime: true, endTime: true } },
      leaves: { where: { date: { in: dates } }, select: { date: true, reason: true } },
    },
  });
  const out: Record<string, Record<string, { onLeave: boolean; leaveReason: string | null; windows: TimeWindow[] }>> = {};
  for (const d of doctors) {
    out[d.id] = {};
    for (const date of dates) {
      const leave = d.leaves.find((l) => l.date === date);
      out[d.id]![date] = {
        onLeave: !!leave,
        leaveReason: leave?.reason ?? null,
        windows: leave
          ? []
          : d.availability
              .filter((a) => a.dayOfWeek === dayOfWeek(date))
              .map((a) => ({ startTime: a.startTime, endTime: a.endTime }))
              .sort((a, b) => a.startTime.localeCompare(b.startTime)),
      };
    }
  }
  return out;
}

