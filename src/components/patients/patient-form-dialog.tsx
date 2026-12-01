"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Gender } from "@prisma/client";
import { createPatientAction, updatePatientAction } from "@/server/actions/clinic";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { cn } from "@/lib/utils";

export type PatientFormValues = {
  fullName: string;
  gender: Gender | "";
  ageMode: "dob" | "age";
  dateOfBirth: string;
  ageYears: string;
  mobile: string;
  email: string;
  address: string;
  whatsappConsent: boolean;
  heightCm?: string;
  weightKg?: string;
  visitType?: "NEW" | "REPEAT";
  nextFollowUpDate?: string;
};

const EMPTY: PatientFormValues = {
  fullName: "",
  gender: "",
  ageMode: "age",
  dateOfBirth: "",
  ageYears: "",
  mobile: "",
  email: "",
  address: "",
  whatsappConsent: true,
  heightCm: "",
  weightKg: "",
  visitType: "NEW",
  nextFollowUpDate: "",
};

export function PatientFormDialog({
  open,
  onOpenChange,
  patientId,
  initial,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set, the dialog edits this patient. */
  patientId?: string;
  initial?: PatientFormValues;
  onCreated?: (patient: { id: string; patientCode: string; fullName: string; mobile: string }) => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<PatientFormValues>(initial ?? EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const editing = !!patientId;

  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time the dialog opens
      setValues(initial ?? EMPTY);
      setErrors({});
      setFormError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof PatientFormValues>(key: K, value: PatientFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...values,
      ageYears: values.ageMode === "age" && values.ageYears !== "" ? Number(values.ageYears) : undefined,
      dateOfBirth: values.ageMode === "dob" ? values.dateOfBirth : undefined,
      // When editing, an emptied field clears the saved value.
      heightCm: values.heightCm ? values.heightCm : editing ? null : undefined,
      weightKg: values.weightKg ? values.weightKg : editing ? null : undefined,
      nextFollowUpDate: values.nextFollowUpDate ? values.nextFollowUpDate : editing ? null : undefined,
    };
    startTransition(async () => {
      const res = editing ? await updatePatientAction(patientId, payload) : await createPatientAction(payload);
      if (!res.ok) {
        // Zod runs the age cross-field check only once the other fields are valid, so flag a missing age here too.
        const ageMissing: Record<string, string> =
          values.ageMode === "age" ? (values.ageYears === "" ? { ageYears: "Enter an age between 0 and 120" } : {}) : values.dateOfBirth === "" ? { dateOfBirth: "Enter a valid date of birth" } : {};
        setErrors({ ...ageMissing, ...(res.fieldErrors ?? {}) });
        setFormError(res.error);
        return;
      }
      toast.success(res.message, { description: `${res.data.fullName} · ${res.data.patientCode}` });
      onOpenChange(false);
      if (!editing) onCreated?.(res.data);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit patient details" : "Register new patient"}</DialogTitle>
          <DialogDescription>
            {editing ? "Update basic details. Medical records are managed by the doctor." : "A patient ID is generated automatically."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <FormError message={formError} />
          <FormField label="Full name" htmlFor="fullName" error={errors.fullName} required>
            <Input id="fullName" value={values.fullName} onChange={(e) => set("fullName", e.target.value)} aria-invalid={!!errors.fullName} autoFocus />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Gender" error={errors.gender} required>
              <Select value={values.gender} onValueChange={(v) => set("gender", v as Gender)}>
                <SelectTrigger className="w-full" aria-invalid={!!errors.gender}>
                  <SelectValue placeholder="Select">{({ FEMALE: "Female", MALE: "Male", OTHER: "Other" } as Record<string, string>)[values.gender]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FEMALE">Female</SelectItem>
                  <SelectItem value="MALE">Male</SelectItem>
                  <SelectItem value="OTHER">Other</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Mobile number" htmlFor="mobile" error={errors.mobile} required>
              <Input
                id="mobile"
                inputMode="tel"
                placeholder="98765 43210"
                value={values.mobile}
                onChange={(e) => set("mobile", e.target.value)}
                aria-invalid={!!errors.mobile}
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">
                Age<span className="text-destructive">*</span>
              </span>
              <div className="inline-flex rounded-md border p-0.5 text-xs" role="radiogroup" aria-label="Age input type">
                {(["age", "dob"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={values.ageMode === m}
                    onClick={() => set("ageMode", m)}
                    className={cn(
                      "rounded px-2 py-1 font-medium text-muted-foreground",
                      values.ageMode === m && "bg-accent text-accent-foreground",
                    )}
                  >
                    {m === "age" ? "Age in years" : "Date of birth"}
                  </button>
                ))}
              </div>
            </div>
            {values.ageMode === "age" ? (
              <FormField label="Age (years)" htmlFor="ageYears" error={errors.ageYears} className="[&>label]:sr-only">
                <Input
                  id="ageYears"
                  type="number"
                  min={0}
                  max={120}
                  value={values.ageYears}
                  onChange={(e) => set("ageYears", e.target.value)}
                  aria-invalid={!!errors.ageYears}
                />
              </FormField>
            ) : (
              <FormField label="Date of birth" htmlFor="dob" error={errors.dateOfBirth} className="[&>label]:sr-only">
                <Input
                  id="dob"
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
                  value={values.dateOfBirth}
                  onChange={(e) => set("dateOfBirth", e.target.value)}
                  aria-invalid={!!errors.dateOfBirth}
                />
              </FormField>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField label="Height (cm)" htmlFor="heightCm" error={errors.heightCm}>
              <Input id="heightCm" inputMode="decimal" value={values.heightCm ?? ""} onChange={(e) => set("heightCm", e.target.value.replace(/[^\d.]/g, ""))} placeholder="Optional" />
            </FormField>
            <FormField label="Weight (kg)" htmlFor="weightKg" error={errors.weightKg}>
              <Input id="weightKg" inputMode="decimal" value={values.weightKg ?? ""} onChange={(e) => set("weightKg", e.target.value.replace(/[^\d.]/g, ""))} placeholder="Optional" />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Visit">
              <div className="grid grid-cols-2 gap-1 rounded-md border p-0.5" role="radiogroup" aria-label="Visit">
                {(
                  [
                    ["NEW", "First visit"],
                    ["REPEAT", "Repeat visit"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={(values.visitType ?? "NEW") === id}
                    onClick={() => set("visitType", id)}
                    className={cn("rounded px-2 py-1.5 text-sm font-medium text-muted-foreground", (values.visitType ?? "NEW") === id && "bg-accent text-accent-foreground")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </FormField>
            <FormField label="Next follow-up" htmlFor="nextFollowUpDate" error={errors.nextFollowUpDate}>
              <Input
                id="nextFollowUpDate"
                type="date"
                min={new Date().toISOString().slice(0, 10)}
                value={values.nextFollowUpDate ?? ""}
                onChange={(e) => set("nextFollowUpDate", e.target.value)}
              />
            </FormField>
          </div>

          <FormField label="Email" htmlFor="email" error={errors.email}>
            <Input id="email" type="email" value={values.email} onChange={(e) => set("email", e.target.value)} aria-invalid={!!errors.email} />
          </FormField>
          <FormField label="Address" htmlFor="address" error={errors.address}>
            <Textarea id="address" rows={2} value={values.address} onChange={(e) => set("address", e.target.value)} />
          </FormField>

          <label className="flex items-start gap-3 rounded-md border bg-muted/40 p-3">
            <Checkbox
              checked={values.whatsappConsent}
              onCheckedChange={(c) => set("whatsappConsent", c === true)}
              className="mt-0.5"
            />
            <span className="text-sm">
              <span className="font-medium">WhatsApp consent</span>
              <span className="block text-muted-foreground">
                Patient agrees to receive appointment updates, prescriptions and bills on WhatsApp. They can reply STOP anytime.
              </span>
            </span>
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              {editing ? "Save changes" : "Register patient"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
