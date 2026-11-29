import type { Metadata } from "next";
import type { AppointmentStatus } from "@prisma/client";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, isValidDateKey, startOfWeek, toDateKey } from "@/lib/time";
import { listAppointments, listDoctors } from "@/server/services/appointments";
import { getScheduleOverview } from "@/server/services/availability";
import { hasFeature } from "@/lib/plans";
import { PageHeader } from "@/components/shared/page-header";
import { AppointmentsWorkspace } from "@/components/appointments/appointments-workspace";

export const metadata: Metadata = { title: "Appointments" };

const STATUSES: AppointmentStatus[] = ["BOOKED", "CHECKED_IN", "WAITING", "IN_CONSULTATION", "COMPLETED", "CANCELLED", "NO_SHOW"];
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function AppointmentsPage({ searchParams }: PageProps<"/clinic/appointments">) {
  const actor = await requirePageAccess("clinicPanel.access");
  const sp = await searchParams;
  const today = toDateKey();

  const view = str(sp.view) === "calendar" ? "calendar" : "list";
  const rawDate = str(sp.date);
  const date = rawDate && isValidDateKey(rawDate) ? rawDate : today;
  const weekStart = startOfWeek(date);
  const doctors = await listDoctors(actor);
  const rawDoctor = str(sp.doctorId);
  const doctorId = rawDoctor && doctors.some((d) => d.id === rawDoctor) ? rawDoctor : null;
  const rawStatus = str(sp.status);
  const status = rawStatus && (STATUSES as string[]).includes(rawStatus) ? (rawStatus as AppointmentStatus) : null;

  const appointments = await listAppointments(actor, {
    from: view === "calendar" ? weekStart : date,
    to: view === "calendar" ? addDays(weekStart, 6) : date,
    doctorId: doctorId ?? undefined,
    status: status ?? undefined,
  });

  // When one doctor is selected, show their working hours, breaks and leave on the calendar.
  const schedule = doctorId
    ? (await getScheduleOverview(actor, { from: view === "calendar" ? weekStart : date, days: view === "calendar" ? 7 : 1, doctorIds: [doctorId] }))[doctorId] ?? null
    : null;

  // Optional preselected patient (from the patient profile "Book appointment" button), scoped to this clinic.
  const patientId = str(sp.patientId);
  const initialPatient = patientId
    ? await db.patient.findFirst({
        where: { id: patientId, clinicId: actor.clinicId },
        select: { id: true, patientCode: true, fullName: true, mobile: true },
      })
    : null;

  return (
    <>
      <PageHeader title="Appointments" description="Book, reschedule and cancel appointments across all doctors." />
      <AppointmentsWorkspace
        view={view}
        date={date}
        weekStart={weekStart}
        doctorId={doctorId}
        status={status}
        appointments={appointments}
        doctors={doctors.map((d) => ({
          id: d.id,
          name: d.user.name,
          specialization: d.specialization,
          slotDurationMinutes: d.slotDurationMinutes,
          isAvailableOnline: d.isAvailableOnline,
        }))}
        today={today}
        canManage={can(actor.role, "appointment.manage")}
        canCheckIn={can(actor.role, "queue.manage")}
        openNew={str(sp.new) === "1"}
        initialPatient={initialPatient}
        schedule={schedule}
        onlineAllowed={hasFeature(actor.clinicPlan, "onlineConsult")}
      />
    </>
  );
}
