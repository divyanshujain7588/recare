"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarX2, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { DaySchedule } from "@/lib/scheduling";
import { addLeaveAction, removeLeaveAction, updateAvailabilityAction } from "@/server/actions/doctor";
import { addDays, formatDateKey, toDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { FormError, FormField } from "@/components/shared/form-field";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first

type DayState = DaySchedule & { hasBreak: boolean };

export function AvailabilityEditor({
  days,
  slotDurationMinutes,
  isAvailableOnline,
}: {
  days: DaySchedule[];
  slotDurationMinutes: number;
  isAvailableOnline: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<DayState[]>(() =>
    days.map((d) => ({ ...d, hasBreak: !!d.breakStart, breakStart: d.breakStart ?? "13:00", breakEnd: d.breakEnd ?? "14:00" })),
  );
  const [slot, setSlot] = useState(String(slotDurationMinutes));
  const [online, setOnline] = useState(isAvailableOnline);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const update = (dow: number, patch: Partial<DayState>) => setState((s) => s.map((d) => (d.dayOfWeek === dow ? { ...d, ...patch } : d)));

  const save = () =>
    startTransition(async () => {
      const res = await updateAvailabilityAction({
        slotDurationMinutes: slot,
        isAvailableOnline: online,
        days: state.map((d) => ({
          dayOfWeek: d.dayOfWeek,
          working: d.working,
          startTime: d.startTime,
          endTime: d.endTime,
          breakStart: d.working && d.hasBreak ? d.breakStart : null,
          breakEnd: d.working && d.hasBreak ? d.breakEnd : null,
        })),
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      setErrors({});
      setFormError(null);
      toast.success(res.message, {
        description: res.data.outsideHours
          ? `${res.data.outsideHours} existing booking(s) now fall outside your hours. Reception can reschedule them.`
          : "Reception's booking calendar now uses these hours.",
      });
      router.refresh();
    });

  const err = (dow: number, field: string) => errors[`days.${state.findIndex((d) => d.dayOfWeek === dow)}.${field}`];

  return (
    <div className="space-y-5">
      <FormError message={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Appointment duration" error={errors.slotDurationMinutes}>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Appointment duration">
            {["10", "15", "20", "30"].map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={slot === m}
                onClick={() => setSlot(m)}
                className={cn(
                  "h-8 flex-1 rounded-md border text-sm font-medium",
                  slot === m ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted",
                )}
              >
                {m} min
              </button>
            ))}
          </div>
        </FormField>
        <label className="flex items-center justify-between gap-3 rounded-md border p-3">
          <span className="text-sm">
            <span className="font-medium">Online consultations</span>
            <span className="block text-xs text-muted-foreground">Allow reception to book audio, video or chat visits</span>
          </span>
          <Switch checked={online} onCheckedChange={setOnline} />
        </label>
      </div>

      <div className="divide-y rounded-lg border">
        {ORDER.map((dow) => {
          const d = state.find((x) => x.dayOfWeek === dow)!;
          return (
            <div key={dow} className="grid gap-3 p-3 md:grid-cols-[150px_1fr] md:items-center">
              <label className="flex items-center gap-3">
                <Switch checked={d.working} onCheckedChange={(v) => update(dow, { working: v })} aria-label={`${DAY_NAMES[dow]} working`} />
                <span className={cn("text-sm font-medium", !d.working && "text-muted-foreground")}>{DAY_NAMES[dow]}</span>
              </label>
              {d.working ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Input type="time" value={d.startTime} onChange={(e) => update(dow, { startTime: e.target.value })} className="w-28" aria-label="Start" />
                  <span className="text-muted-foreground">to</span>
                  <Input type="time" value={d.endTime} onChange={(e) => update(dow, { endTime: e.target.value })} className="w-28" aria-label="End" />
                  <label className="ml-2 flex items-center gap-2 text-muted-foreground">
                    <Switch size="sm" checked={d.hasBreak} onCheckedChange={(v) => update(dow, { hasBreak: v })} aria-label="Break" />
                    Break
                  </label>
                  {d.hasBreak ? (
                    <>
                      <Input type="time" value={d.breakStart ?? ""} onChange={(e) => update(dow, { breakStart: e.target.value })} className="w-28" aria-label="Break start" />
                      <span className="text-muted-foreground">to</span>
                      <Input type="time" value={d.breakEnd ?? ""} onChange={(e) => update(dow, { breakEnd: e.target.value })} className="w-28" aria-label="Break end" />
                    </>
                  ) : null}
                  {err(dow, "endTime") || err(dow, "breakStart") || err(dow, "breakEnd") ? (
                    <p className="w-full text-xs text-destructive">{err(dow, "endTime") ?? err(dow, "breakStart") ?? err(dow, "breakEnd")}</p>
                  ) : null}
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">Not working</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          Save availability
        </Button>
      </div>
    </div>
  );
}

export function LeaveManager({ leaves }: { leaves: { id: string; date: string; reason: string | null }[] }) {
  const router = useRouter();
  const [date, setDate] = useState(addDays(toDateKey(), 1));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await addLeaveAction({ date, reason });
      if (!res.ok) {
        setError(res.fieldErrors?.date ?? res.error);
        return;
      }
      setError(null);
      setReason("");
      toast.success(res.message, { description: `${formatDateKey(date)} is blocked for booking.` });
      router.refresh();
    });
  };
  const remove = (id: string) =>
    startTransition(async () => {
      const res = await removeLeaveAction({ leaveId: id });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(res.message);
        router.refresh();
      }
    });

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="space-y-3" noValidate>
        <FormError message={error} />
        <div className="grid grid-cols-2 gap-2">
          <Input type="date" min={toDateKey()} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Leave date" />
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" maxLength={200} aria-label="Reason" />
        </div>
        <Button type="submit" variant="outline" className="w-full" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Plus />}
          Add leave day
        </Button>
        <p className="text-xs text-muted-foreground">A day with bookings must be cleared by reception first.</p>
      </form>
      {leaves.length ? (
        <ul className="divide-y rounded-lg border">
          {leaves.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <CalendarX2 className="size-4 text-red-600" />
              <span className="font-medium">{formatDateKey(l.date)}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{l.reason ?? ""}</span>
              <Button variant="ghost" size="icon-sm" onClick={() => remove(l.id)} disabled={pending} aria-label={`Remove leave on ${l.date}`}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No upcoming leave.</p>
      )}
    </div>
  );
}
