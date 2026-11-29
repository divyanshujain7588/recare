"use client";

import { Fragment, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  LogIn,
  MoreHorizontal,
  Link2,
  Receipt,
  User,
  UserX,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { AppointmentListItem } from "@/server/services/appointments";
import { checkInAction, markNoShowAction } from "@/server/actions/clinic";
import { MeetingLinkDialog, type MeetingLinkTarget } from "./meeting-link-dialog";
import { addDays, formatDateKey, formatTime, formatTimeKey, toDateKey, formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/empty-state";
import { APPOINTMENT_STATUS_OPTIONS, AppointmentStatusBadge } from "@/components/shared/status-badge";
import { AppointmentsTable } from "./appointments-table";
import { BookAppointmentDialog } from "./book-appointment-dialog";
import { RescheduleDialog, type RescheduleTarget } from "./reschedule-dialog";
import { CancelAppointmentDialog, type CancelTarget } from "./cancel-dialog";
import type { PickedPatient } from "./patient-picker";
import type { DoctorOption } from "./types";

type Props = {
  view: "list" | "calendar";
  date: string;
  weekStart: string;
  doctorId: string | null;
  status: string | null;
  appointments: AppointmentListItem[];
  doctors: DoctorOption[];
  today: string;
  canManage: boolean;
  canCheckIn: boolean;
  openNew: boolean;
  initialPatient: PickedPatient | null;
  /** Working hours / leave per date for the filtered doctor (null when no doctor filter). */
  schedule: Record<string, DayInfo> | null;
  onlineAllowed: boolean;
};

const STATUS_BORDER: Record<string, string> = {
  BOOKED: "border-l-blue-500",
  CHECKED_IN: "border-l-slate-400",
  WAITING: "border-l-amber-500",
  IN_CONSULTATION: "border-l-violet-500",
  COMPLETED: "border-l-green-600",
  CANCELLED: "border-l-slate-300",
  NO_SHOW: "border-l-red-500",
};

export function AppointmentsWorkspace(props: Props) {
  const { view, date, weekStart, appointments, doctors, today, canManage, canCheckIn, schedule } = props;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [bookOpen, setBookOpen] = useState(props.openNew && canManage);
  const [reschedule, setReschedule] = useState<RescheduleTarget | null>(null);
  const [cancel, setCancel] = useState<CancelTarget | null>(null);
  const [linkTarget, setLinkTarget] = useState<MeetingLinkTarget | null>(null);
  const [pending, startTransition] = useTransition();

  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("new");
    next.delete("patientId");
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  };

  const checkIn = (a: AppointmentListItem) =>
    startTransition(async () => {
      const res = await checkInAction({ appointmentId: a.id });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`${a.patient.fullName} checked in`, { description: `Token ${res.data.tokenNumber} · ${a.doctor.user.name}` });
        router.refresh();
      }
    });

  const noShow = (a: AppointmentListItem) =>
    startTransition(async () => {
      const res = await markNoShowAction({ appointmentId: a.id });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`${a.patient.fullName} marked as no-show`);
        router.refresh();
      }
    });

  const actions = (a: AppointmentListItem, trigger?: React.ReactNode) => {
    const isToday = toDateKey(a.startsAt) === today;
    const future = a.startsAt > new Date();
    const canResched = canManage && a.status === "BOOKED" && future;
    const canCancel = canManage && ["BOOKED", "CHECKED_IN", "WAITING"].includes(a.status);
    const canCheck = canCheckIn && a.status === "BOOKED" && isToday;
    const canNoShow = canManage && a.status === "BOOKED" && !future;
    const canLink = canManage && a.type === "ONLINE" && !["COMPLETED", "CANCELLED", "NO_SHOW"].includes(a.status);
    const canBill = canManage && a.status === "COMPLETED";
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {trigger ?? (
            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${a.patient.fullName}`}>
              <MoreHorizontal />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {canCheck ? (
            <DropdownMenuItem onSelect={() => checkIn(a)} disabled={pending}>
              <LogIn /> Check in
            </DropdownMenuItem>
          ) : null}
          {canResched ? (
            <DropdownMenuItem
              onSelect={() =>
                setReschedule({
                  id: a.id,
                  doctorId: a.doctor.id,
                  doctorName: a.doctor.user.name,
                  patientName: a.patient.fullName,
                  currentLabel: formatDateTime(a.startsAt),
                  currentDate: toDateKey(a.startsAt),
                })
              }
            >
              <Clock /> Reschedule
            </DropdownMenuItem>
          ) : null}
          {canLink ? (
            <DropdownMenuItem onSelect={() => setLinkTarget({ appointmentId: a.id, patientName: a.patient.fullName, current: a.meetingLink })}>
              <Link2 /> {a.meetingLink ? "Change meeting link" : "Add meeting link"}
            </DropdownMenuItem>
          ) : null}
          {canBill ? (
            <DropdownMenuItem asChild>
              <Link href={a.invoice ? `/clinic/billing/${a.invoice.id}` : `/clinic/billing?bill=${a.id}`}>
                <Receipt /> {a.invoice ? "View bill" : "Create bill"}
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem asChild>
            <Link href={`/clinic/patients/${a.patient.id}`}>
              <User /> View patient
            </Link>
          </DropdownMenuItem>
          {canNoShow ? (
            <DropdownMenuItem onSelect={() => noShow(a)} disabled={pending}>
              <UserX /> Mark no-show
            </DropdownMenuItem>
          ) : null}
          {canCancel ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setCancel({ id: a.id, patientName: a.patient.fullName, label: formatDateTime(a.startsAt) })}
              >
                <XCircle /> Cancel appointment
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const step = view === "calendar" ? 7 : 1;
  const anchor = view === "calendar" ? weekStart : date;
  const shift = (n: number) => go({ date: addDays(anchor, n * step) });
  const rangeLabel =
    view === "calendar" ? `${formatDateKey(weekStart)} – ${formatDateKey(addDays(weekStart, 6))}` : formatDateKey(date);

  const activeCount = appointments.filter((a) => a.status !== "CANCELLED").length;

  return (
    <>
      {/* Toolbar */}
      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-card p-0.5" role="tablist" aria-label="View">
            {(
              [
                { v: "list", label: "List", icon: List },
                { v: "calendar", label: "Calendar", icon: CalendarDays },
              ] as const
            ).map((t) => (
              <button
                key={t.v}
                role="tab"
                aria-selected={view === t.v}
                onClick={() => go({ view: t.v === "list" ? null : t.v })}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-muted-foreground",
                  view === t.v && "bg-accent text-accent-foreground",
                )}
              >
                <t.icon className="size-4" /> {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" onClick={() => shift(-1)} aria-label="Previous">
              <ChevronLeft />
            </Button>
            <Button variant="outline" onClick={() => go({ date: null })} disabled={date === today}>
              Today
            </Button>
            <Button variant="outline" size="icon" onClick={() => shift(1)} aria-label="Next">
              <ChevronRight />
            </Button>
          </div>
          <Input
            type="date"
            value={date}
            onChange={(e) => e.target.value && go({ date: e.target.value })}
            className="w-40"
            aria-label="Go to date"
          />
          <span className="text-sm font-medium">{rangeLabel}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
          <Select value={props.doctorId ?? "all"} onValueChange={(v) => go({ doctorId: v === "all" ? null : v })}>
            <SelectTrigger className="w-48" aria-label="Filter by doctor">
              <SelectValue>{doctors.find((d) => d.id === props.doctorId)?.name ?? "All doctors"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All doctors</SelectItem>
              {doctors.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={props.status ?? "all"} onValueChange={(v) => go({ status: v === "all" ? null : v })}>
            <SelectTrigger className="w-40" aria-label="Filter by status">
              <SelectValue>{APPOINTMENT_STATUS_OPTIONS.find((o) => o.value === props.status)?.label ?? "All statuses"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {APPOINTMENT_STATUS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canManage ? (
            <Button onClick={() => setBookOpen(true)}>
              <CalendarPlus /> Book appointment
            </Button>
          ) : null}
        </div>
      </div>

      {view === "list" ? (
        <Card className="gap-0 py-0">
          <div className="flex items-center justify-between border-b px-4 py-3 text-sm">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">{date === today ? "Today" : formatDateKey(date)}</span>
              {schedule ? <DayHours info={schedule[date]} inline /> : null}
            </span>
            <span className="text-muted-foreground">{activeCount} active appointments</span>
          </div>
          {appointments.length ? (
            <AppointmentsTable rows={appointments} renderActions={(a) => actions(a)} />
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No appointments for this day"
              description="Try another date or doctor, or book a new appointment."
              action={
                canManage ? (
                  <Button size="sm" onClick={() => setBookOpen(true)}>
                    <CalendarPlus /> Book appointment
                  </Button>
                ) : null
              }
            />
          )}
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((day) => {
            const items = appointments.filter((a) => toDateKey(a.startsAt) === day);
            const isToday = day === today;
            return (
              <Card key={day} className={cn("min-h-40 gap-0 py-0", isToday && "border-primary/50")}>
                <div className={cn("border-b px-3 py-2", isToday && "bg-accent")}>
                  <div className="flex items-center justify-between">
                    <span className={cn("text-sm font-medium", isToday && "text-accent-foreground")}>{formatDateKey(day)}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{items.filter((a) => a.status !== "CANCELLED").length}</span>
                  </div>
                  {schedule ? <DayHours info={schedule[day]} /> : null}
                </div>
                <div className="flex max-h-[520px] flex-col gap-1.5 overflow-y-auto p-2">
                  {items.length === 0 ? <p className="py-4 text-center text-xs text-muted-foreground">No appointments</p> : null}
                  {items.map((a) => (
                    <Fragment key={a.id}>
                    {actions(
                      a,
                      <button
                        type="button"
                        className={cn(
                          "w-full rounded-md border border-l-[3px] bg-card px-2 py-1.5 text-left transition-colors hover:bg-muted",
                          STATUS_BORDER[a.status],
                          a.status === "CANCELLED" && "opacity-60",
                        )}
                      >
                        <span className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold tabular-nums">{formatTime(a.startsAt)}</span>
                          {a.type === "ONLINE" ? <span className="text-[10px] font-medium text-violet-700">Online</span> : null}
                        </span>
                        <span className={cn("block truncate text-xs font-medium", a.status === "CANCELLED" && "line-through")}>
                          {a.patient.fullName}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">{a.doctor.user.name}</span>
                      </button>,
                    )}
                    </Fragment>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {view === "calendar" ? (
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
          {(["BOOKED", "WAITING", "IN_CONSULTATION", "COMPLETED", "NO_SHOW", "CANCELLED"] as const).map((s) => (
            <AppointmentStatusBadge key={s} status={s} />
          ))}
        </div>
      ) : null}

      <BookAppointmentDialog
        onlineAllowed={props.onlineAllowed}
        open={bookOpen}
        onOpenChange={setBookOpen}
        doctors={doctors}
        today={today}
        initialPatient={props.initialPatient}
        initialDoctorId={props.doctorId ?? undefined}
        initialDate={view === "list" ? date : undefined}
      />
      <RescheduleDialog target={reschedule} today={today} onOpenChange={(o) => !o && setReschedule(null)} />
      <CancelAppointmentDialog target={cancel} onOpenChange={(o) => !o && setCancel(null)} />
      <MeetingLinkDialog target={linkTarget} onOpenChange={(o) => !o && setLinkTarget(null)} />
    </>
  );
}

export type DayInfo = { onLeave: boolean; leaveReason: string | null; windows: { startTime: string; endTime: string }[] };

/** The filtered doctor's hours for a day: working windows (gaps are breaks), "Not working" or "On leave". */
function DayHours({ info, inline = false }: { info?: DayInfo; inline?: boolean }) {
  if (!info) return null;
  const cls = inline ? "text-xs" : "mt-0.5 block text-[11px] leading-tight";
  if (info.onLeave) {
    return <span className={cn(cls, "font-medium text-red-700")}>On leave{info.leaveReason ? ` · ${info.leaveReason}` : ""}</span>;
  }
  if (info.windows.length === 0) return <span className={cn(cls, "text-muted-foreground")}>Not working</span>;
  return (
    <span className={cn(cls, "text-muted-foreground tabular-nums")}>
      {info.windows.map((w) => `${formatTimeKey(w.startTime)}–${formatTimeKey(w.endTime)}`).join(", ")}
    </span>
  );
}
