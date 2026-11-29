"use client";

import { useEffect, useState } from "react";
import { CalendarX2 } from "lucide-react";
import { getSlotsAction } from "@/server/actions/clinic";
import type { Slot } from "@/server/services/appointments";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTimeKey } from "@/lib/time";
import { cn } from "@/lib/utils";

/** Loads a doctor's slots for a date and lets the user pick a free one. */
export function SlotPicker({
  doctorId,
  date,
  value,
  onChange,
  excludeAppointmentId,
  invalid,
}: {
  doctorId: string;
  date: string;
  value: string;
  onChange: (time: string) => void;
  excludeAppointmentId?: string;
  invalid?: boolean;
}) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onLeave, setOnLeave] = useState(false);

  useEffect(() => {
    if (!doctorId || !date) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show skeleton while the new slots load
    setSlots(null);
    setError(null);
    getSlotsAction({ doctorId, date, excludeAppointmentId }).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setSlots(res.data.slots);
        setOnLeave(res.data.onLeave);
      } else {
        setError(res.error);
        setSlots([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [doctorId, date, excludeAppointmentId]);

  if (!doctorId || !date) {
    return <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Choose a doctor and date to see slots.</p>;
  }
  if (slots === null) {
    return (
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <Skeleton key={i} className="h-8" />
        ))}
      </div>
    );
  }
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (slots.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        <CalendarX2 className="size-4" />
        {onLeave ? "The doctor is on leave on this day." : "The doctor is not available on this day."}
      </div>
    );
  }

  const free = slots.filter((s) => s.available).length;
  const groups = [
    { label: "Morning", items: slots.filter((s) => s.time < "12:00") },
    { label: "Afternoon", items: slots.filter((s) => s.time >= "12:00" && s.time < "17:00") },
    { label: "Evening", items: slots.filter((s) => s.time >= "17:00") },
  ].filter((g) => g.items.length);

  return (
    <div className={cn("space-y-3 rounded-lg", invalid && "ring-2 ring-destructive/30 ring-offset-2")}>
      <p className="text-xs text-muted-foreground">{free ? `${free} slots free` : "All slots are booked or past for this day."}</p>
      {groups.map((g) => (
        <div key={g.label}>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">{g.label}</p>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5" role="radiogroup" aria-label={`${g.label} slots`}>
            {g.items.map((s) => (
              <button
                key={s.time}
                type="button"
                role="radio"
                aria-checked={value === s.time}
                disabled={!s.available}
                title={s.reason === "booked" ? "Already booked" : s.reason === "past" ? "In the past" : undefined}
                onClick={() => onChange(s.time)}
                className={cn(
                  "h-8 rounded-md border text-xs font-medium tabular-nums transition-colors",
                  s.available && "hover:border-primary hover:text-primary",
                  value === s.time && "border-primary bg-primary text-primary-foreground hover:text-primary-foreground",
                  !s.available && "cursor-not-allowed bg-muted text-muted-foreground/60 line-through",
                )}
              >
                {formatTimeKey(s.time)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
