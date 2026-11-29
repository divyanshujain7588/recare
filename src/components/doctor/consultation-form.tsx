"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Lock, Save } from "lucide-react";
import { toast } from "sonner";
import { completeConsultationAction, saveConsultationDraftAction } from "@/server/actions/doctor";
import { addDays, toDateKey } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormError, FormField } from "@/components/shared/form-field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type ConsultationValues = {
  chiefComplaint: string;
  symptoms: string;
  bloodPressure: string;
  temperatureC: string;
  pulse: string;
  weightKg: string;
  diagnosis: string;
  clinicalNotes: string;
  followUpDate: string;
};

/**
 * The doctor's clinical note. Everything here is typed by the doctor:
 * the app makes no diagnosis or treatment suggestions.
 */
export function ConsultationForm({
  appointmentId,
  initial,
  readOnly,
  hasIssuedPrescription,
}: {
  appointmentId: string;
  initial: ConsultationValues;
  readOnly: boolean;
  hasIssuedPrescription: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, startSave] = useTransition();
  const [completing, startComplete] = useTransition();
  const [dirty, setDirty] = useState(false);

  const set = (k: keyof ConsultationValues, value: string) => {
    setV((s) => ({ ...s, [k]: value }));
    setDirty(true);
  };
  const payload = () => ({ appointmentId, ...v });

  const save = () =>
    startSave(async () => {
      const res = await saveConsultationDraftAction(payload());
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      setErrors({});
      setFormError(null);
      setDirty(false);
      toast.success(res.message);
      router.refresh();
    });

  const complete = () =>
    startComplete(async () => {
      const res = await completeConsultationAction(payload());
      setConfirmOpen(false);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      setDirty(false);
      toast.success(res.message, { description: "Reception can now bill this visit." });
      router.refresh();
    });

  const field = (k: keyof ConsultationValues, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <FormField label={label} htmlFor={`c-${k}`} error={errors[k]}>
      <Input id={`c-${k}`} value={v[k]} onChange={(e) => set(k, e.target.value)} disabled={readOnly} aria-invalid={!!errors[k]} {...props} />
    </FormField>
  );
  const area = (k: keyof ConsultationValues, label: string, rows: number, placeholder?: string) => (
    <FormField label={label} htmlFor={`c-${k}`} error={errors[k]}>
      <Textarea
        id={`c-${k}`}
        rows={rows}
        value={v[k]}
        onChange={(e) => set(k, e.target.value)}
        disabled={readOnly}
        placeholder={placeholder}
        aria-invalid={!!errors[k]}
      />
    </FormField>
  );

  return (
    <div className="space-y-5">
      {readOnly ? (
        <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          <Lock className="size-4" /> This consultation is completed. The record is locked; prescriptions can still be corrected with a new version.
        </div>
      ) : null}
      <FormError message={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        {area("chiefComplaint", "Chief complaint", 2, "Main reason for the visit, in the patient's words")}
        {area("symptoms", "Symptoms", 2, "Onset, duration, severity")}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Vitals</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {field("bloodPressure", "BP (mmHg)", { placeholder: "120/80", inputMode: "numeric" })}
          {field("temperatureC", "Temp (°C)", { type: "number", step: "0.1", min: 30, max: 45, placeholder: "36.8" })}
          {field("pulse", "Pulse (/min)", { type: "number", min: 20, max: 250, placeholder: "72" })}
          {field("weightKg", "Weight (kg)", { type: "number", step: "0.1", min: 0.5, max: 350, placeholder: "65" })}
        </div>
      </div>

      {area("diagnosis", "Diagnosis", 2, "Required to complete the consultation")}
      {area("clinicalNotes", "Clinical notes", 4, "Examination findings, plan. Private to doctors.")}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Follow-up date" htmlFor="c-followUpDate" error={errors.followUpDate} hint="Reception sees only this date, not your notes.">
          <div className="flex gap-2">
            <Input
              id="c-followUpDate"
              type="date"
              min={addDays(toDateKey(), 1)}
              value={v.followUpDate}
              onChange={(e) => set("followUpDate", e.target.value)}
              disabled={readOnly}
              aria-invalid={!!errors.followUpDate}
            />
            {!readOnly ? (
              <div className="flex gap-1">
                {[7, 14, 30].map((d) => (
                  <Button key={d} type="button" variant="outline" size="sm" className="h-8" onClick={() => set("followUpDate", addDays(toDateKey(), d))}>
                    {d}d
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
        </FormField>
      </div>

      {!readOnly ? (
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">{dirty ? "Unsaved changes" : "All changes saved"}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={save} disabled={saving || completing}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />}
              Save draft
            </Button>
            <Button
              onClick={() => {
                if (!v.diagnosis.trim()) {
                  setErrors({ diagnosis: "Enter a diagnosis before completing" });
                  return;
                }
                setConfirmOpen(true);
              }}
              disabled={saving || completing}
            >
              <CheckCircle2 /> Complete consultation
            </Button>
          </div>
        </div>
      ) : null}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Complete this consultation?</AlertDialogTitle>
            <AlertDialogDescription>
              The clinical record will be locked and the visit marked completed for reception to bill.
              {hasIssuedPrescription ? "" : " No prescription has been issued yet; you can still issue one afterwards."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={completing}>Keep editing</AlertDialogCancel>
            <Button onClick={complete} disabled={completing}>
              {completing ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
              Complete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
