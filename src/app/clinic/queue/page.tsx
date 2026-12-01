import type { Metadata } from "next";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { listDoctors } from "@/server/services/appointments";
import { getTodayQueue } from "@/server/services/queue";
import { formatDateKey } from "@/lib/time";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { QueueBoard } from "@/components/queue/queue-board";

export const metadata: Metadata = { title: "Queue" };

export default async function QueuePage({ searchParams }: PageProps<"/clinic/queue">) {
  const actor = await requirePageAccess("clinicPanel.access");
  const sp = await searchParams;
  const doctors = await listDoctors(actor);
  const requested = typeof sp.doctorId === "string" ? sp.doctorId : null;
  const doctorId = requested && doctors.some((d) => d.id === requested) ? requested : null;
  const queue = await getTodayQueue(actor, { doctorId: doctorId ?? undefined });
  // "Check in now" right after registering a patient: preselect them in the walk-in form (scoped to this clinic).
  const patientId = typeof sp.patientId === "string" ? sp.patientId : null;
  const initialPatient = patientId
    ? await db.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true, patientCode: true, fullName: true, mobile: true } })
    : null;

  return (
    <>
      <PageHeader title="Queue" description={`Today's live queue, ${formatDateKey(queue.date)}. Tokens restart from 1 for each doctor every day.`} />
      <QueueBoard
        entries={queue.entries}
        pendingCheckIns={queue.pendingCheckIns}
        doctors={doctors.map((d) => ({
          id: d.id,
          name: d.user.name,
          specialization: d.specialization,
          slotDurationMinutes: d.slotDurationMinutes,
          isAvailableOnline: d.isAvailableOnline,
        }))}
        doctorId={doctorId}
        canManage={can(actor.role, "queue.manage")}
        initialPatient={initialPatient}
      />
    </>
  );
}
