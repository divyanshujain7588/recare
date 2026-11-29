"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Loader2, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { processQueueAction, runRemindersAction, updateNotificationSettingsAction } from "@/server/actions/whatsapp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormError, FormField } from "@/components/shared/form-field";

type Settings = {
  notifyAppointments: boolean;
  notifyPrescriptions: boolean;
  notifyBilling: boolean;
  appointmentReminders: boolean;
  reminderHoursBefore: number;
  medicineReminders: boolean;
  followUpReminders: boolean;
  feedbackRequests: boolean;
  emergencyMessage: string;
};

const TOGGLES: { key: keyof Settings; label: string; hint: string }[] = [
  { key: "notifyAppointments", label: "Appointment updates", hint: "Booked, rescheduled, cancelled, thank-you after the visit" },
  { key: "notifyPrescriptions", label: "Prescriptions", hint: "Issued prescription PDF to the patient" },
  { key: "notifyBilling", label: "Bills and payments", hint: "Invoice PDF and payment receipts" },
  { key: "appointmentReminders", label: "Appointment reminders", hint: "Before the visit, with Confirm / Reschedule / Cancel" },
  { key: "medicineReminders", label: "Medicine reminders", hint: "Daily while a prescription is active" },
  { key: "followUpReminders", label: "Follow-up reminders", hint: "When a follow-up is due, with Book follow-up" },
  { key: "feedbackRequests", label: "Feedback requests", hint: "Rate-your-visit button after consultations" },
];

export function NotificationSettingsForm({ initial }: { initial: Settings & { name: string } }) {
  const router = useRouter();
  const [v, setV] = useState<Settings>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateNotificationSettingsAction(v);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      setErrors({});
      setFormError(null);
      toast.success(res.message);
      router.refresh();
    });
  };

  return (
    <form onSubmit={save} className="space-y-4" noValidate>
      <FormError message={formError} />
      <div className="grid gap-2 sm:grid-cols-2">
        {TOGGLES.map((t) => (
          <label key={t.key} className="flex items-start justify-between gap-3 rounded-md border p-3">
            <span className="text-sm">
              <span className="font-medium">{t.label}</span>
              <span className="block text-xs text-muted-foreground">{t.hint}</span>
            </span>
            <Switch checked={v[t.key] as boolean} onCheckedChange={(c) => setV((s) => ({ ...s, [t.key]: c }))} aria-label={t.label} />
          </label>
        ))}
      </div>
      <FormField label="Reminder lead time (hours before the appointment)" htmlFor="ns-hours" error={errors.reminderHoursBefore}>
        <Input
          id="ns-hours"
          type="number"
          min={1}
          max={168}
          className="w-32"
          value={v.reminderHoursBefore}
          onChange={(e) => setV((s) => ({ ...s, reminderHoursBefore: Number(e.target.value) }))}
        />
      </FormField>
      <FormField label="Emergency message" htmlFor="ns-emergency" error={errors.emergencyMessage} hint="Sent when a patient types an emergency word. Must mention 112.">
        <Textarea id="ns-emergency" rows={2} value={v.emergencyMessage} onChange={(e) => setV((s) => ({ ...s, emergencyMessage: e.target.value }))} />
      </FormField>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          Save settings
        </Button>
      </div>
    </form>
  );
}

const LOOKAHEAD = [
  { v: "0", label: "Due now (uses the lead time)" },
  { v: "72", label: "Treat the next 3 days as due" },
  { v: "168", label: "Treat the next 7 days as due" },
  { v: "336", label: "Treat the next 14 days as due" },
];

export function ReminderControls() {
  const router = useRouter();
  const [lookahead, setLookahead] = useState("168");
  const [pending, startTransition] = useTransition();

  const run = () =>
    startTransition(async () => {
      const res = await runRemindersAction({ lookaheadHours: lookahead });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const d = res.data;
      toast.success(`Reminders: ${d.delivered} sent, ${d.skipped} skipped`, {
        description: `${d.appointmentReminders} appointment · ${d.followUps} follow-up · ${d.medicineReminders} medicine (new). Repeats are never sent twice.`,
      });
      router.refresh();
    });

  const flush = () =>
    startTransition(async () => {
      const res = await processQueueAction();
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`Queue processed: ${res.data.sent} sent, ${res.data.skipped} skipped, ${res.data.failed} failed`);
        router.refresh();
      }
    });

  return (
    <div className="space-y-3">
      <Select value={lookahead} onValueChange={setLookahead}>
        <SelectTrigger className="w-full" aria-label="Reminder window">
          <SelectValue>{LOOKAHEAD.find((l) => l.v === lookahead)?.label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {LOOKAHEAD.map((l) => (
            <SelectItem key={l.v} value={l.v}>
              {l.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button className="w-full" onClick={run} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <BellRing />}
        Run reminders now
      </Button>
      <Button variant="outline" className="w-full" onClick={flush} disabled={pending}>
        <Send /> Retry pending queue
      </Button>
      <p className="text-xs text-muted-foreground">
        Same as <code className="rounded bg-muted px-1">npm run notifications:run</code>. In production this would run on a schedule.
      </p>
    </div>
  );
}
