import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { listAppointments } from "@/server/services/appointments";
import { getScheduleOverview } from "@/server/services/availability";
import { addDays, formatDateKey, formatTimeKey, isValidDateKey, toDateKey } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { AppointmentsTable } from "@/components/appointments/appointments-table";
import { ConsultationLink } from "@/components/doctor/doctor-actions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Appointments" };

export default async function DoctorAppointmentsPage({ searchParams }: PageProps<"/doctor/appointments">) {
  const actor = await requirePageAccess("doctorPanel.access");
  const sp = await searchParams;
  const today = toDateKey();
  const date = typeof sp.date === "string" && isValidDateKey(sp.date) ? sp.date : today;
  const [rows, schedule] = await Promise.all([
    listAppointments(actor, { from: date, to: date }),
    getScheduleOverview(actor, { from: date, days: 1, doctorIds: [actor.doctorProfileId ?? ""] }),
  ]);
  const info = schedule[actor.doctorProfileId ?? ""]?.[date];
  const hours = info?.onLeave
    ? "On leave"
    : info?.windows.length
      ? info.windows.map((w) => `${formatTimeKey(w.startTime)}–${formatTimeKey(w.endTime)}`).join(", ")
      : "Not working";

  return (
    <>
      {date === today ? <AutoRefresh intervalMs={10_000} /> : null}
      <PageHeader title="Appointments" description="Your schedule, one day at a time." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="icon" aria-label="Previous day">
          <Link href={`/doctor/appointments?date=${addDays(date, -1)}`}>
            <ChevronLeft />
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/doctor/appointments">Today</Link>
        </Button>
        <Button asChild variant="outline" size="icon" aria-label="Next day">
          <Link href={`/doctor/appointments?date=${addDays(date, 1)}`}>
            <ChevronRight />
          </Link>
        </Button>
        <span className="ml-1 text-sm font-medium">{formatDateKey(date)}</span>
        <span className="text-sm text-muted-foreground">· {hours}</span>
      </div>
      <Card className="gap-0 py-0">
        {rows.length ? (
          <AppointmentsTable
            rows={rows}
            showDoctor={false}
            patientHrefBase="/doctor/patients"
            renderActions={(a) => (
              <ConsultationLink appointment={a} isToday={date === today} busy={rows.some((r) => r.status === "IN_CONSULTATION")} />
            )}
          />
        ) : (
          <EmptyState icon={CalendarDays} title="No appointments on this day" description={info?.onLeave ? "You are on leave." : undefined} />
        )}
      </Card>
    </>
  );
}
