import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CalendarCheck2, CalendarDays, Clock, IndianRupee, UserPlus } from "lucide-react";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getClinicDashboard } from "@/server/services/dashboard";
import { formatPaise } from "@/lib/format";
import { formatDateKey, formatTime } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { TodayList } from "@/components/dashboard/today-list";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Dashboard" };

/** Deliberately light: what a small clinic's front desk needs today, nothing more. */
export default async function ClinicDashboardPage() {
  const actor = await requirePageAccess("clinicPanel.access");
  const data = await getClinicDashboard(actor);
  const { stats } = data;
  const firstName = actor.name.split(" ")[0];
  const canRegister = can(actor.role, "patient.create");
  const canBook = can(actor.role, "appointment.manage");

  return (
    <>
      <AutoRefresh intervalMs={15_000} />
      <PageHeader
        title={`Good day, ${firstName}`}
        description={formatDateKey(data.today)}
        actions={
          <>
            {/* On phones these live behind the "+" in the bottom bar. */}
            {canRegister ? (
              <Button asChild className="max-md:hidden">
                <Link href="/clinic/patients?new=1">
                  <UserPlus /> Register patient
                </Link>
              </Button>
            ) : null}
            {canBook ? (
              <Button asChild variant="outline" className="max-md:hidden">
                <Link href="/clinic/appointments?new=1">
                  <CalendarCheck /> Book appointment
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <StatCard label="Today's patients" value={stats.todayPatients} hint={`${stats.completedToday} seen`} icon={CalendarDays} />
        <StatCard label="Waiting now" value={stats.waiting} hint="Checked in, not yet seen" icon={Clock} />
        <StatCard label="Bills to collect" value={formatPaise(stats.dueAmount)} hint={`${stats.dueCount} bill${stats.dueCount === 1 ? "" : "s"}`} icon={IndianRupee} />
        <Link href="/clinic/follow-ups" className="rounded-xl transition-colors hover:bg-accent/40">
          <StatCard label="Follow-ups" value={stats.followUpsDue} hint="Next 7 days" icon={CalendarCheck2} />
        </Link>
      </div>

      <Card className="mt-6 gap-0 py-0">
        <CardHeader className="flex flex-row items-center justify-between border-b py-4">
          <div>
            <CardTitle>Today</CardTitle>
            <CardDescription>All doctors, in time order</CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/clinic/appointments">All appointments</Link>
          </Button>
        </CardHeader>
        <CardContent className="px-0">
          {data.todayAppointments.length ? (
            <TodayList
              canCheckIn={can(actor.role, "queue.manage")}
              canBill={can(actor.role, "billing.view")}
              rows={data.todayAppointments.map((a) => ({
                id: a.id,
                time: formatTime(a.startsAt),
                status: a.status,
                token: a.queueEntry?.tokenNumber ?? null,
                patient: a.patient,
                doctorName: a.doctor.user.name,
                online: a.type === "ONLINE",
                bill: a.invoice ? { id: a.invoice.id, due: a.invoice.total - a.invoice.amountPaid } : null,
              }))}
            />
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No patients today yet"
              description="Book an appointment, or register a walk-in patient."
              action={
                canBook ? (
                  <Button asChild size="sm">
                    <Link href="/clinic/appointments?new=1">Book appointment</Link>
                  </Button>
                ) : undefined
              }
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
