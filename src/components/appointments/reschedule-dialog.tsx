"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { rescheduleAppointmentAction } from "@/server/actions/clinic";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SlotPicker } from "./slot-picker";
import { formatDateKey, formatTimeKey } from "@/lib/time";

export type RescheduleTarget = {
  id: string;
  doctorId: string;
  doctorName: string;
  patientName: string;
  currentLabel: string;
  currentDate: string;
};

export function RescheduleDialog({
  target,
  today,
  onOpenChange,
}: {
  target: RescheduleTarget | null;
  today: string;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!target) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when a new appointment is chosen
    setDate(target.currentDate >= today ? target.currentDate : today);
    setTime("");
    setErrors({});
    setFormError(null);
  }, [target, today]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (!time) {
      setErrors({ time: "Select a new time slot" });
      return;
    }
    startTransition(async () => {
      const res = await rescheduleAppointmentAction({ appointmentId: target.id, date, time });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        setTime("");
        setVersion((v) => v + 1);
        return;
      }
      toast.success(res.message, { description: `${target.patientName} · ${formatDateKey(date)}, ${formatTimeKey(time)}` });
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Reschedule appointment</DialogTitle>
          <DialogDescription>
            {target ? `${target.patientName} with ${target.doctorName}. Currently ${target.currentLabel}.` : null}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <FormError message={formError} />
          <FormField label="New date" htmlFor="rs-date" error={errors.date} required>
            <Input
              id="rs-date"
              type="date"
              min={today}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setTime("");
              }}
              className="sm:w-48"
            />
          </FormField>
          <FormField label="New time slot" error={errors.time} required>
            {target ? (
              <SlotPicker
                key={version}
                doctorId={target.doctorId}
                date={date}
                value={time}
                onChange={setTime}
                excludeAppointmentId={target.id}
                invalid={!!errors.time}
              />
            ) : null}
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Keep current time
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              Reschedule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
