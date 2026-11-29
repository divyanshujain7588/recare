import type { Metadata } from "next";
import Link from "next/link";
import { ListOrdered, LogIn, Stethoscope } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { getTodayQueue } from "@/server/services/queue";
import { formatDateKey, formatTime } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { AppointmentTypeLabel, QueueStatusBadge } from "@/components/shared/status-badge";
import { CallNextButton, ConsultationLink } from "@/components/doctor/doctor-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Live queue" };

function minutesSince(d: Date) {
  return Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
}

export default async function DoctorQueuePage() {
  const actor = await requirePageAccess("doctorPanel.access");
  const { date, entries, pendingCheckIns } = await getTodayQueue(actor);
  const current = entries.find((e) => e.status === "IN_CONSULTATION");
  const waiting = entries.filter((e) => e.status === "WAITING");
  const skipped = entries.filter((e) => e.status === "SKIPPED");
  const done = entries.filter((e) => e.status === "COMPLETED");
  const onlineToday = pendingCheckIns.filter((a) => a.type === "ONLINE");

  return (
    <>
      <AutoRefresh intervalMs={10_000} />
      <PageHeader
        title="Live queue"
        description={`Your queue for ${formatDateKey(date)}. Reception checks patients in; it updates here within 10 seconds.`}
        actions={<CallNextButton size="lg" disabled={!waiting.length || !!current} />}
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Now with you</CardTitle>
            </CardHeader>
            <CardContent>
              {current ? (
                <div className="flex flex-wrap items-center gap-4">
                  <span className="flex h-12 min-w-14 items-center justify-center rounded-md bg-primary px-2 font-mono text-lg font-semibold text-primary-foreground">
                    {String(current.tokenNumber).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{current.patient.fullName}</p>
                    <p className="text-xs text-muted-foreground">
                      {current.patient.patientCode} · called {current.calledAt ? formatTime(current.calledAt) : "—"}
                    </p>
                  </div>
                  {current.appointment ? (
                    <Button asChild>
                      <Link href={`/doctor/consultations/${current.appointment.id}`}>
                        <Stethoscope /> Open consultation
                      </Link>
                    </Button>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No patient in consultation. {waiting.length ? `Call token ${waiting[0]!.tokenNumber} when ready.` : "Nobody is waiting."}
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Waiting</CardTitle>
              <CardDescription>{waiting.length} in line, in token order</CardDescription>
            </CardHeader>
            {waiting.length || skipped.length ? (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Token</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead className="hidden sm:table-cell">Waiting</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-4 text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...waiting, ...skipped].map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="pl-4 font-mono font-semibold">{String(e.tokenNumber).padStart(2, "0")}</TableCell>
                      <TableCell>
                        <Link href={`/doctor/patients/${e.patient.id}`} className="font-medium hover:text-primary hover:underline">
                          {e.patient.fullName}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {e.patient.patientCode}
                          {e.appointment?.source === "WALK_IN" ? " · walk-in" : e.appointment ? ` · appt ${formatTime(e.appointment.startsAt)}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="hidden tabular-nums sm:table-cell">{minutesSince(e.checkedInAt)} min</TableCell>
                      <TableCell>
                        <QueueStatusBadge status={e.status} />
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        {e.appointment && !current && e.status === "WAITING" ? (
                          <ConsultationLink appointment={{ id: e.appointment.id, status: "WAITING", type: e.appointment.type }} isToday />
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState icon={ListOrdered} title="Nobody is waiting" description="Patients appear here as soon as reception checks them in." />
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Online today</CardTitle>
              <CardDescription>Start these from here at the booked time</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {onlineToday.length ? (
                <ul className="divide-y">
                  {onlineToday.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="w-16 shrink-0 text-sm font-medium tabular-nums">{formatTime(a.startsAt)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{a.patient.fullName}</p>
                        <AppointmentTypeLabel type={a.type} mode={a.onlineMode} />
                      </div>
                      {!current ? <ConsultationLink appointment={{ id: a.id, status: "BOOKED", type: a.type }} isToday /> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">No online consultations left today.</p>
              )}
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Not arrived yet</CardTitle>
              <CardDescription>Booked in-person, not checked in</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {pendingCheckIns.filter((a) => a.type === "IN_PERSON").length ? (
                <ul className="divide-y">
                  {pendingCheckIns
                    .filter((a) => a.type === "IN_PERSON")
                    .map((a) => (
                      <li key={a.id} className="flex items-center gap-3 px-4 py-2">
                        <span className="w-16 shrink-0 text-sm tabular-nums">{formatTime(a.startsAt)}</span>
                        <span className="min-w-0 flex-1 truncate text-sm">{a.patient.fullName}</span>
                      </li>
                    ))}
                </ul>
              ) : (
                <EmptyState icon={LogIn} title="Everyone has arrived" />
              )}
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Completed today</CardTitle>
              <CardDescription>{done.length} consultations</CardDescription>
            </CardHeader>
            <CardContent className="max-h-72 overflow-y-auto px-0">
              {done.length ? (
                <ul className="divide-y">
                  {done.map((e) => (
                    <li key={e.id} className="flex items-center gap-3 px-4 py-2">
                      <span className="font-mono text-xs font-semibold">{String(e.tokenNumber).padStart(2, "0")}</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{e.patient.fullName}</span>
                      {e.appointment ? (
                        <Link href={`/doctor/consultations/${e.appointment.id}`} className="text-xs font-medium text-primary hover:underline">
                          View
                        </Link>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing completed yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
