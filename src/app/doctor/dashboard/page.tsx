import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Clock, Stethoscope, Wallet } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { getDoctorDashboard } from "@/server/services/dashboard";
import { formatPaise } from "@/lib/format";
import { formatDateKey, formatTime } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { AppointmentTypeLabel } from "@/components/shared/status-badge";
import { AppointmentsTable } from "@/components/appointments/appointments-table";
import { CallNextButton, ConsultationLink } from "@/components/doctor/doctor-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Doctor dashboard" };

export default async function DoctorDashboardPage() {
  const actor = await requirePageAccess("doctorPanel.access");
  const data = await getDoctorDashboard(actor);
  const { stats, revenue } = data;

  return (
    <>
      <AutoRefresh intervalMs={10_000} />
      <PageHeader
        title={`Good day, ${actor.name}`}
        description={`Your overview for ${formatDateKey(data.today)}.`}
        actions={<CallNextButton disabled={!stats.waiting || !!data.current} />}
      />

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <StatCard label="Waiting for you" value={stats.waiting} hint="Checked in at reception" icon={Clock} />
        <StatCard label="Today's patients" value={stats.todayAppointments} hint={`${stats.onlineToday} online`} icon={CalendarDays} />
        <StatCard label="Seen today" value={stats.completedToday} hint="Bill made automatically" icon={CheckCircle2} />
        <StatCard label="Collected today" value={formatPaise(revenue.collectedToday)} hint="Your consultations" icon={Wallet} />
      </div>

      <div className="mt-4 grid gap-4 md:mt-6 md:gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Today&apos;s schedule</CardTitle>
              <CardDescription>Your appointments only. Updates every 10 seconds.</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {data.appointments.length ? (
                <AppointmentsTable
                  rows={data.appointments}
                  showDoctor={false}
                  patientHrefBase="/doctor/patients"
                  renderActions={(a) => <ConsultationLink appointment={a} isToday busy={!!data.current} />}
                />
              ) : (
                <EmptyState icon={CalendarDays} title="No appointments today" />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6 max-xl:order-first">
          <Card>
            <CardHeader>
              <CardTitle>Current consultation</CardTitle>
            </CardHeader>
            <CardContent>
              {data.current ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 min-w-12 items-center justify-center rounded-md bg-primary px-2 font-mono text-base font-semibold text-primary-foreground">
                      {data.current.queueEntry ? String(data.current.queueEntry.tokenNumber).padStart(2, "0") : "OL"}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{data.current.patient.fullName}</p>
                      <p className="text-xs text-muted-foreground">
                        {data.current.patient.patientCode}
                        {data.current.consultation ? ` · since ${formatTime(data.current.consultation.startedAt)}` : ""}
                      </p>
                      <AppointmentTypeLabel type={data.current.type} mode={data.current.onlineMode} />
                    </div>
                  </div>
                  <Button asChild className="w-full">
                    <Link href={`/doctor/consultations/${data.current.id}`}>
                      <Stethoscope /> Continue consultation
                    </Link>
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">No patient in consultation. {stats.waiting ? `${stats.waiting} waiting.` : "Nobody is waiting."}</p>
                  <CallNextButton disabled={!stats.waiting} />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
