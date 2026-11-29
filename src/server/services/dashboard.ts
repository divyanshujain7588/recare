import { db } from "@/lib/db";
import { can } from "@/lib/auth/permissions";
import { addDays, dayRange, toDateKey } from "@/lib/time";
import { APPOINTMENT_LIST_SELECT } from "./appointments";
import { getRevenue } from "./billing";
import { assertCan, type ActorContext } from "./context";

export type ActivityPoint = { date: string; completed: number; upcoming: number; cancelled: number };

/** Appointment counts per day for a date window, grouped by outcome. */
async function activity(clinicId: string, from: string, days: number, doctorId?: string): Promise<ActivityPoint[]> {
  const { start } = dayRange(from);
  const { end } = dayRange(addDays(from, days - 1));
  const rows = await db.appointment.findMany({
    where: { clinicId, startsAt: { gte: start, lt: end }, ...(doctorId ? { doctorId } : {}) },
    select: { startsAt: true, status: true },
  });
  const points = Array.from({ length: days }, (_, i) => ({ date: addDays(from, i), completed: 0, upcoming: 0, cancelled: 0 }));
  const byDate = new Map(points.map((p) => [p.date, p]));
  for (const r of rows) {
    const p = byDate.get(toDateKey(r.startsAt));
    if (!p) continue;
    if (r.status === "COMPLETED") p.completed++;
    else if (r.status === "CANCELLED" || r.status === "NO_SHOW") p.cancelled++;
    else p.upcoming++;
  }
  return points;
}

export async function getClinicDashboard(actor: ActorContext) {
  assertCan(actor, "clinicPanel.access");
  const today = toDateKey();
  const { start, end } = dayRange(today);
  const clinicId = actor.clinicId;

  const [todayAppointments, totalPatients, newPatientsToday, waiting, completedToday, pendingBills, readyToBill, followUpsDue, chart, revenue] =
    await Promise.all([
      db.appointment.findMany({ where: { clinicId, startsAt: { gte: start, lt: end } }, select: APPOINTMENT_LIST_SELECT, orderBy: { startsAt: "asc" } }),
      db.patient.count({ where: { clinicId } }),
      db.patient.count({ where: { clinicId, createdAt: { gte: start, lt: end } } }),
      db.queueEntry.count({ where: { clinicId, queueDate: today, status: "WAITING" } }),
      db.appointment.count({ where: { clinicId, status: "COMPLETED", startsAt: { gte: start, lt: end } } }),
      db.invoice.aggregate({
        where: { clinicId, status: { in: ["UNPAID", "PARTIALLY_PAID"] } },
        _count: true,
        _sum: { total: true, amountPaid: true },
      }),
      db.appointment.count({
        where: { clinicId, status: "COMPLETED", invoice: null, startsAt: { gte: dayRange(addDays(today, -30)).start } },
      }),
      db.consultation.count({
        where: { clinicId, status: "COMPLETED", followUpDate: { gte: today, lte: addDays(today, 7) }, appointment: { followUps: { none: {} } } },
      }),
      activity(clinicId, addDays(today, -10), 14),
      can(actor.role, "revenue.clinic.view") ? getRevenue(actor) : Promise.resolve(null),
    ]);

  const active = todayAppointments.filter((a) => a.status !== "CANCELLED");
  return {
    today,
    stats: {
      todayAppointments: active.length,
      todayOnline: active.filter((a) => a.type === "ONLINE").length,
      totalPatients,
      newPatientsToday,
      waiting,
      completedToday,
      pendingBills: pendingBills._count,
      pendingAmount: (pendingBills._sum.total ?? 0) - (pendingBills._sum.amountPaid ?? 0),
      readyToBill,
      followUpsDue,
    },
    revenue,
    todayAppointments,
    chart,
  };
}

export async function getDoctorDashboard(actor: ActorContext) {
  assertCan(actor, "doctorPanel.access");
  const doctorId = actor.doctorProfileId ?? "__none__";
  const today = toDateKey();
  const { start, end } = dayRange(today);
  const now = new Date();

  const [appointments, waiting, current, upcoming, upcomingCount, revenue, chart] = await Promise.all([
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
    db.appointment.findMany({
      where: { clinicId: actor.clinicId, doctorId, status: "BOOKED", startsAt: { gte: end } },
      select: APPOINTMENT_LIST_SELECT,
      orderBy: { startsAt: "asc" },
      take: 6,
    }),
    db.appointment.count({ where: { clinicId: actor.clinicId, doctorId, status: "BOOKED", startsAt: { gte: now } } }),
    getRevenue(actor),
    activity(actor.clinicId, addDays(today, -6), 7, doctorId),
  ]);

  return {
    today,
    doctorId,
    stats: {
      todayAppointments: appointments.length,
      waiting,
      completedToday: appointments.filter((a) => a.status === "COMPLETED").length,
      onlineToday: appointments.filter((a) => a.type === "ONLINE").length,
      upcoming: upcomingCount,
    },
    current,
    appointments,
    upcoming,
    revenue,
    chart,
  };
}
