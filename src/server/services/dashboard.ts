import { db } from "@/lib/db";
import { addDays, dayRange, toDateKey } from "@/lib/time";
import { APPOINTMENT_LIST_SELECT } from "./appointments";
import { getRevenue } from "./billing";
import { assertCan, type ActorContext } from "./context";

/** Light dashboard for small clinics: today's list, who is waiting, bills to collect and follow-ups. */
export async function getClinicDashboard(actor: ActorContext) {
  assertCan(actor, "clinicPanel.access");
  const today = toDateKey();
  const { start, end } = dayRange(today);
  const clinicId = actor.clinicId;

  const [todayAppointments, waiting, due, followUpsDue, deskFollowUpsDue] = await Promise.all([
    db.appointment.findMany({
      where: { clinicId, startsAt: { gte: start, lt: end }, status: { not: "CANCELLED" } },
      select: { ...APPOINTMENT_LIST_SELECT, invoice: { select: { id: true, status: true, total: true, amountPaid: true } } },
      orderBy: { startsAt: "asc" },
    }),
    db.queueEntry.count({ where: { clinicId, queueDate: today, status: "WAITING" } }),
    db.invoice.aggregate({
      where: { clinicId, status: { in: ["UNPAID", "PARTIALLY_PAID"] } },
      _count: true,
      _sum: { total: true, amountPaid: true },
    }),
    db.consultation.count({
      where: { clinicId, status: "COMPLETED", followUpDate: { gte: today, lte: addDays(today, 7) }, appointment: { followUps: { none: {} } } },
    }),
    // Follow-up dates entered at the desk, not booked yet.
    db.patient.count({
      where: {
        clinicId,
        nextFollowUpDate: { gte: today, lte: addDays(today, 7) },
        appointments: { none: { status: { notIn: ["CANCELLED", "NO_SHOW"] }, startsAt: { gte: start } } },
      },
    }),
  ]);

  return {
    today,
    stats: {
      todayPatients: todayAppointments.length,
      waiting,
      completedToday: todayAppointments.filter((a) => a.status === "COMPLETED").length,
      dueCount: due._count,
      dueAmount: (due._sum.total ?? 0) - (due._sum.amountPaid ?? 0),
      followUpsDue: followUpsDue + deskFollowUpsDue,
    },
    todayAppointments,
  };
}

export async function getDoctorDashboard(actor: ActorContext) {
  assertCan(actor, "doctorPanel.access");
  const doctorId = actor.doctorProfileId ?? "__none__";
  const today = toDateKey();
  const { start, end } = dayRange(today);

  const [appointments, waiting, current, revenue] = await Promise.all([
    db.appointment.findMany({
      where: { clinicId: actor.clinicId, doctorId, startsAt: { gte: start, lt: end }, status: { not: "CANCELLED" } },
      select: APPOINTMENT_LIST_SELECT,
      orderBy: { startsAt: "asc" },
    }),
    db.queueEntry.count({ where: { clinicId: actor.clinicId, doctorId, queueDate: today, status: "WAITING" } }),
    db.appointment.findFirst({
      where: { clinicId: actor.clinicId, doctorId, status: "IN_CONSULTATION" },
      select: {
        id: true,
        type: true,
        onlineMode: true,
        queueEntry: { select: { tokenNumber: true } },
        patient: { select: { fullName: true, patientCode: true } },
        consultation: { select: { startedAt: true } },
      },
    }),
    getRevenue(actor),
  ]);

  return {
    today,
    doctorId,
    stats: {
      todayAppointments: appointments.length,
      waiting,
      completedToday: appointments.filter((a) => a.status === "COMPLETED").length,
      onlineToday: appointments.filter((a) => a.type === "ONLINE").length,
    },
    current,
    appointments,
    revenue,
  };
}
