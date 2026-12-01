import { db } from "@/lib/db";
import { addDays, dayRange, toDateKey } from "@/lib/time";
import { assertCan, type ActorContext } from "./context";

/**
 * Follow-ups recommended by doctors, for reception to schedule.
 * Only the follow-up date, doctor and patient contact are exposed. Diagnosis and notes are never selected.
 */
export async function listFollowUps(actor: ActorContext, opts: { windowDays?: number } = {}) {
  assertCan(actor, "followUp.view");
  const today = toDateKey();
  const rows = await db.consultation.findMany({
    where: {
      clinicId: actor.clinicId,
      status: "COMPLETED",
      followUpDate: { not: null, gte: addDays(today, -14), lte: addDays(today, opts.windowDays ?? 30) },
    },
    select: {
      id: true,
      followUpDate: true,
      completedAt: true,
      appointmentId: true,
      patient: { select: { id: true, fullName: true, patientCode: true, mobile: true, whatsappConsent: true } },
      doctor: { select: { id: true, user: { select: { name: true } } } },
      appointment: {
        select: {
          followUps: {
            where: { status: { notIn: ["CANCELLED", "NO_SHOW"] } },
            select: { id: true, startsAt: true, status: true },
            orderBy: { startsAt: "asc" },
            take: 1,
          },
        },
      },
    },
    orderBy: { followUpDate: "asc" },
  });
  const fromVisits = rows.map((r) => ({
    key: r.id,
    consultationId: r.id as string | null,
    appointmentId: r.appointmentId as string | null,
    followUpDate: r.followUpDate!,
    visitDate: r.completedAt as Date | null,
    patient: r.patient,
    doctor: r.doctor as { id: string; user: { name: string } } | null,
    booked: r.appointment.followUps[0] ?? null,
    overdue: r.followUpDate! < today,
  }));

  // Follow-up dates entered at the front desk (register / voice), e.g. carried over from the old register.
  const desk = await db.patient.findMany({
    where: { clinicId: actor.clinicId, nextFollowUpDate: { gte: addDays(today, -14), lte: addDays(today, opts.windowDays ?? 30) } },
    select: {
      id: true,
      fullName: true,
      patientCode: true,
      mobile: true,
      whatsappConsent: true,
      nextFollowUpDate: true,
      appointments: {
        where: { status: { notIn: ["CANCELLED", "NO_SHOW"] }, startsAt: { gte: dayRange(today).start } },
        select: { id: true, startsAt: true, status: true },
        orderBy: { startsAt: "asc" },
        take: 1,
      },
    },
  });
  const fromDesk = desk.map((p) => ({
    key: `desk:${p.id}`,
    consultationId: null,
    appointmentId: null,
    followUpDate: p.nextFollowUpDate!,
    visitDate: null,
    patient: { id: p.id, fullName: p.fullName, patientCode: p.patientCode, mobile: p.mobile, whatsappConsent: p.whatsappConsent },
    doctor: null,
    booked: p.appointments[0] ?? null,
    overdue: p.nextFollowUpDate! < today,
  }));

  return [...fromVisits, ...fromDesk].sort((a, b) => a.followUpDate.localeCompare(b.followUpDate));
}
