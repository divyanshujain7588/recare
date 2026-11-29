import { db } from "@/lib/db";
import { addDays, toDateKey } from "@/lib/time";
import { assertCan, type ActorContext } from "./context";
import { assertFeature } from "./plan";

/**
 * Follow-ups recommended by doctors, for reception to schedule.
 * Only the follow-up date, doctor and patient contact are exposed. Diagnosis and notes are never selected.
 */
export async function listFollowUps(actor: ActorContext, opts: { windowDays?: number } = {}) {
  assertCan(actor, "followUp.view");
  await assertFeature(actor.clinicId, "followUps");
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
  return rows.map((r) => ({
    consultationId: r.id,
    appointmentId: r.appointmentId,
    followUpDate: r.followUpDate!,
    visitDate: r.completedAt,
    patient: r.patient,
    doctor: r.doctor,
    booked: r.appointment.followUps[0] ?? null,
    overdue: r.followUpDate! < today,
  }));
}
