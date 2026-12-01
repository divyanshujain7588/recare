"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BellRing,
  Loader2,
  LogIn,
  MoreHorizontal,
  Play,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Stethoscope,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type { QueueEntryItem } from "@/server/services/queue";
import { callNextAction, checkInAction, updateQueueEntryAction } from "@/server/actions/clinic";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/empty-state";
import { QueueStatusBadge, AppointmentTypeLabel } from "@/components/shared/status-badge";
import type { DoctorOption } from "@/components/appointments/types";
import { WalkInDialog } from "./walk-in-dialog";
import type { PickedPatient } from "@/components/appointments/patient-picker";

type PendingCheckIn = {
  id: string;
  startsAt: Date;
  type: "IN_PERSON" | "ONLINE";
  onlineMode: "AUDIO" | "VIDEO" | "CHAT" | null;
  patient: { id: string; patientCode: string; fullName: string };
  doctor: { id: string; user: { name: string } };
};

type Action = "start" | "complete" | "skip" | "requeue" | "remove";

function minutesSince(d: Date, now: number) {
  return Math.max(0, Math.round((now - new Date(d).getTime()) / 60000));
}

function Token({ n, className }: { n: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 min-w-10 items-center justify-center rounded-md bg-muted px-1.5 font-mono text-sm font-semibold tabular-nums",
        className,
      )}
    >
      {String(n).padStart(2, "0")}
    </span>
  );
}

export function QueueBoard({
  entries,
  pendingCheckIns,
  doctors,
  doctorId,
  canManage,
  initialPatient = null,
}: {
  entries: QueueEntryItem[];
  pendingCheckIns: PendingCheckIn[];
  doctors: DoctorOption[];
  doctorId: string | null;
  canManage: boolean;
  initialPatient?: PickedPatient | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [walkInOpen, setWalkInOpen] = useState(() => params.get("walkin") === "1" && canManage);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [now, setNow] = useState(() => Date.now());

  // Keep wait times fresh and pick up changes made at other desks.
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      router.refresh();
    }, 10_000);
    return () => clearInterval(t);
  }, [router]);

  const run = (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, success?: (res: never) => string) => {
    setBusy(key);
    startTransition(async () => {
      const res = await fn();
      setBusy(null);
      if (!res.ok) toast.error(res.error ?? "Something went wrong");
      else {
        if (success) toast.success(success(res as never));
        router.refresh();
      }
    });
  };

  const act = (e: QueueEntryItem, action: Action) =>
    run(`${e.id}:${action}`, () => updateQueueEntryAction({ entryId: e.id, action }), () => {
      const verb = { start: "sent to doctor", complete: "completed", skip: "skipped", requeue: "back in queue", remove: "removed from queue" }[action];
      return `Token ${e.tokenNumber} ${verb}`;
    });

  const setDoctor = (id: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (id) next.set("doctorId", id);
    else next.delete("doctorId");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  const visibleDoctors = doctorId ? doctors.filter((d) => d.id === doctorId) : doctors;
  const waiting = entries.filter((e) => e.status === "WAITING");
  const skipped = entries.filter((e) => e.status === "SKIPPED");
  const done = entries.filter((e) => e.status === "COMPLETED" || e.status === "CANCELLED");

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by doctor">
          {[{ id: null, name: "All doctors" }, ...doctors.map((d) => ({ id: d.id, name: d.name }))].map((d) => (
            <button
              key={d.id ?? "all"}
              role="tab"
              aria-selected={doctorId === d.id}
              onClick={() => setDoctor(d.id)}
              className={cn(
                "h-8 rounded-md border bg-card px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                doctorId === d.id && "border-primary bg-accent text-accent-foreground",
              )}
            >
              {d.name}
            </button>
          ))}
        </div>
        <div className="flex gap-2 md:ml-auto">
          <Button variant="outline" onClick={() => router.refresh()} aria-label="Refresh queue">
            <RefreshCw /> Refresh
          </Button>
          {canManage ? (
            <Button onClick={() => setWalkInOpen(true)}>
              <UserPlus /> Walk-in check-in
            </Button>
          ) : null}
        </div>
      </div>

      {/* Now serving, per doctor */}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {visibleDoctors.map((d) => {
          const current = entries.find((e) => e.doctorId === d.id && e.status === "IN_CONSULTATION");
          const waitingCount = waiting.filter((e) => e.doctorId === d.id).length;
          return (
            <Card key={d.id} className="gap-3 px-4 py-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{d.name}</p>
                  <p className="text-xs text-muted-foreground">{d.specialization}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Users className="size-3.5" /> {waitingCount} waiting
                </span>
              </div>
              <div className="flex items-center gap-3 rounded-md border bg-muted/40 p-3">
                {current ? (
                  <>
                    <Token n={current.tokenNumber} className="h-10 min-w-12 bg-primary text-base text-primary-foreground" />
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Now with doctor</p>
                      <p className="truncate text-sm font-medium">{current.patient.fullName}</p>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="flex size-10 items-center justify-center rounded-md bg-card text-muted-foreground">
                      <Stethoscope className="size-4" />
                    </span>
                    <p className="text-sm text-muted-foreground">No patient with the doctor</p>
                  </>
                )}
              </div>
              {canManage && current ? (
                <p className="text-xs text-muted-foreground">The doctor completes the consultation from the Doctor Panel.</p>
              ) : null}
              {canManage ? (
                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    disabled={!waitingCount || !!current || busy !== null}
                    title={current ? "The doctor completes the current consultation first" : undefined}
                    onClick={() =>
                      run(`${d.id}:next`, () => callNextAction({ doctorId: d.id }), (res: { data: { tokenNumber: number } }) => `Token ${res.data.tokenNumber} called`)
                    }
                  >
                    {busy === `${d.id}:next` ? <Loader2 className="animate-spin" /> : <BellRing />}
                    Call next
                  </Button>

                </div>
              ) : null}
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="gap-0 py-0 xl:col-span-2">
          <CardHeader className="border-b py-4">
            <CardTitle>Waiting list</CardTitle>
            <CardDescription>In token order. Syncs with the Doctor Panel every 10 seconds.</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            {waiting.length || skipped.length ? (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Token</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead className="hidden md:table-cell">Doctor</TableHead>
                    <TableHead className="hidden sm:table-cell">Waiting</TableHead>
                    <TableHead>Status</TableHead>
                    {canManage ? <TableHead className="pr-4 text-right">Actions</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...waiting, ...skipped].map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="pl-4">
                        <Token n={e.tokenNumber} />
                      </TableCell>
                      <TableCell>
                        <Link href={`/clinic/patients/${e.patient.id}`} className="font-medium hover:text-primary hover:underline">
                          {e.patient.fullName}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {e.patient.patientCode}
                          {e.appointment?.source === "WALK_IN" ? " · walk-in" : e.appointment ? ` · appt ${formatTime(e.appointment.startsAt)}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{e.doctor.user.name}</TableCell>
                      <TableCell className="hidden whitespace-nowrap tabular-nums sm:table-cell">
                        {minutesSince(e.checkedInAt, now)} min
                        <span className="block text-xs text-muted-foreground">since {formatTime(e.checkedInAt)}</span>
                      </TableCell>
                      <TableCell>
                        <QueueStatusBadge status={e.status} />
                      </TableCell>
                      {canManage ? (
                        <TableCell className="pr-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy !== null}
                              onClick={() => act(e, "start")}
                              className="hidden sm:inline-flex"
                            >
                              {busy === `${e.id}:start` ? <Loader2 className="animate-spin" /> : <Play />}
                              Send in
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={`More actions for token ${e.tokenNumber}`}>
                                  <MoreHorizontal />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem className="sm:hidden" onSelect={() => act(e, "start")}>
                                  <Play /> Send in to doctor
                                </DropdownMenuItem>
                                {e.status === "WAITING" ? (
                                  <DropdownMenuItem onSelect={() => act(e, "skip")}>
                                    <SkipForward /> Skip (not present)
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem onSelect={() => act(e, "requeue")}>
                                    <RotateCcw /> Back to queue
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onSelect={() => act(e, "remove")}>
                                  <Trash2 /> Remove from queue
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState icon={Users} title="Nobody is waiting" description="Checked-in patients appear here with their token." />
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Arriving today</CardTitle>
              <CardDescription>Booked, not yet checked in</CardDescription>
            </CardHeader>
            <CardContent className="max-h-[420px] overflow-y-auto px-0">
              {pendingCheckIns.length ? (
                <ul className="divide-y">
                  {pendingCheckIns.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="w-16 shrink-0 text-sm font-medium tabular-nums">{formatTime(a.startsAt)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{a.patient.fullName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {a.doctor.user.name} · <AppointmentTypeLabel type={a.type} mode={a.onlineMode} />
                        </p>
                      </div>
                      {canManage ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() =>
                            run(`${a.id}:checkin`, () => checkInAction({ appointmentId: a.id }), (res: { data: { tokenNumber: number } }) => `${a.patient.fullName} checked in · Token ${res.data.tokenNumber}`)
                          }
                        >
                          {busy === `${a.id}:checkin` ? <Loader2 className="animate-spin" /> : <LogIn />}
                          Check in
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={LogIn} title="Everyone has arrived" description="No more booked patients to check in today." />
              )}
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Done today</CardTitle>
              <CardDescription>{done.filter((e) => e.status === "COMPLETED").length} completed</CardDescription>
            </CardHeader>
            <CardContent className="max-h-72 overflow-y-auto px-0">
              {done.length ? (
                <ul className="divide-y">
                  {done.map((e) => (
                    <li key={e.id} className="flex items-center gap-3 px-4 py-2">
                      <Token n={e.tokenNumber} className="h-6 min-w-8 text-xs" />
                      <span className="min-w-0 flex-1 truncate text-sm">{e.patient.fullName}</span>
                      <QueueStatusBadge status={e.status} />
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

      {canManage ? <WalkInDialog open={walkInOpen} onOpenChange={setWalkInOpen} doctors={doctors} initialPatient={initialPatient} /> : null}
    </>
  );
}
