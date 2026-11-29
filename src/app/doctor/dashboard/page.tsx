import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Clock, Stethoscope, Users, Video } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { getDoctorDashboard } from "@/server/services/dashboard";
import { formatDateKey } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { AppointmentsTable } from "@/components/appointments/appointments-table";
import { ActivityChart } from "@/components/dashboard/activity-chart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DOCTOR_SECTIONS } from "../sections";

export const metadata: Metadata = { title: "Doctor dashboard" };

export default async function DoctorDashboardPage() {
  const actor = await requirePageAccess("doctorPanel.access");
  const data = await getDoctorDashboard(actor);
  const { stats } = data;

  return (
    <>
      <PageHeader title={`Good day, ${actor.name}`} description={`Your overview for ${formatDateKey(data.today)}.`} />

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <StatCard label="Today's appointments" value={stats.todayAppointments} hint={`${stats.onlineToday} online`} icon={CalendarDays} />
        <StatCard label="Waiting for you" value={stats.waiting} hint="Checked in at reception" icon={Clock} />
        <StatCard label="Completed today" value={stats.completedToday} icon={CheckCircle2} />
        <StatCard label="Patients seen" value={stats.patientsSeen} hint="All time, unique" icon={Users} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="gap-0 py-0 xl:col-span-2">
          <CardHeader className="border-b py-4">
            <CardTitle>Today&apos;s schedule</CardTitle>
            <CardDescription>Your appointments only</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            {data.appointments.length ? (
              <AppointmentsTable rows={data.appointments} showDoctor={false} linkPatients={false} />
            ) : (
              <EmptyState icon={CalendarDays} title="No appointments today" description="Enjoy the quiet day." />
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Now with you</CardTitle>
            </CardHeader>
            <CardContent>
              {data.current ? (
                <div className="flex items-center gap-3">
                  <span className="flex h-10 min-w-12 items-center justify-center rounded-md bg-primary font-mono text-base font-semibold text-primary-foreground">
                    {String(data.current.tokenNumber).padStart(2, "0")}
                  </span>
                  <div>
                    <p className="font-medium">{data.current.patient.fullName}</p>
                    <p className="text-xs text-muted-foreground">{data.current.patient.patientCode}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <Stethoscope className="size-4" /> No patient in consultation. Reception will send the next patient in.
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your last 7 days</CardTitle>
            </CardHeader>
            <CardContent>
              <ActivityChart data={data.chart} today={data.today} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Coming in Phase 2</CardTitle>
              <CardDescription>Consultation tools for doctors</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1">
                {DOCTOR_SECTIONS.map((s) => (
                  <li key={s.slug}>
                    <Link href={`/doctor/${s.slug}`} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                      {s.label}
                      <span className="text-xs text-muted-foreground">Preview</span>
                    </Link>
                  </li>
                ))}
                <li className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                  <Video className="size-4" /> Audio, video and chat consultations
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
