import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CalendarDays, CheckCircle2, Clock, IndianRupee, ListOrdered, UserPlus, Users } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getClinicDashboard } from "@/server/services/dashboard";
import { formatPaise } from "@/lib/format";
import { formatDateKey } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { AppointmentsTable } from "@/components/appointments/appointments-table";
import { ActivityChart } from "@/components/dashboard/activity-chart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Dashboard" };

export default async function ClinicDashboardPage() {
  const actor = await requirePageAccess("clinicPanel.access");
  const data = await getClinicDashboard(actor);
  const { stats } = data;
  const firstName = actor.name.split(" ")[0];

  const quickActions = [
    { href: "/clinic/patients?new=1", label: "Register patient", icon: UserPlus, show: can(actor.role, "patient.create") },
    { href: "/clinic/appointments?new=1", label: "Book appointment", icon: CalendarCheck, show: can(actor.role, "appointment.manage") },
    { href: "/clinic/queue", label: "Check in patient", icon: ListOrdered, show: can(actor.role, "queue.manage") },
    { href: "/clinic/appointments?view=calendar", label: "Open calendar", icon: CalendarDays, show: true },
  ].filter((a) => a.show);

  return (
    <>
      <PageHeader title={`Good day, ${firstName}`} description={`Here is what is happening today, ${formatDateKey(data.today)}.`} />

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-5">
        <StatCard label="Today's appointments" value={stats.todayAppointments} hint={`${stats.todayOnline} online`} icon={CalendarDays} />
        <StatCard label="Registered patients" value={stats.totalPatients} hint={`${stats.newPatientsToday} new today`} icon={Users} />
        <StatCard label="Waiting now" value={stats.waiting} hint="Checked in, not yet seen" icon={Clock} />
        <StatCard label="Completed today" value={stats.completedToday} hint="Consultations finished" icon={CheckCircle2} />
        <StatCard
          label="Pending bills"
          value={stats.pendingBills}
          hint={`${formatPaise(stats.pendingAmount)} outstanding`}
          icon={IndianRupee}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="gap-0 py-0 xl:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between border-b py-4">
            <div>
              <CardTitle>Today&apos;s appointments</CardTitle>
              <CardDescription>All doctors, in time order</CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/clinic/appointments">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="px-0">
            {data.todayAppointments.length ? (
              <div className="max-h-[420px] overflow-auto">
                <AppointmentsTable rows={data.todayAppointments} />
              </div>
            ) : (
              <EmptyState
                icon={CalendarDays}
                title="No appointments today"
                description="Booked appointments for today will show up here."
                action={
                  <Button asChild size="sm">
                    <Link href="/clinic/appointments?new=1">Book appointment</Link>
                  </Button>
                }
              />
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Quick actions</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">
              {quickActions.map((a) => (
                <Link
                  key={a.href}
                  href={a.href}
                  className="flex flex-col gap-2 rounded-md border p-3 text-sm font-medium transition-colors hover:border-primary/40 hover:bg-accent"
                >
                  <a.icon className="size-4 text-primary" />
                  {a.label}
                </Link>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Appointment activity</CardTitle>
              <CardDescription>Last 10 days and the next 3</CardDescription>
            </CardHeader>
            <CardContent>
              <ActivityChart data={data.chart} today={data.today} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
