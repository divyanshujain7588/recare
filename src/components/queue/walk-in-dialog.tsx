"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { walkInAction } from "@/server/actions/clinic";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { PatientPicker, type PickedPatient } from "@/components/appointments/patient-picker";
import { PatientFormDialog } from "@/components/patients/patient-form-dialog";
import type { DoctorOption } from "@/components/appointments/types";

export function WalkInDialog({
  open,
  onOpenChange,
  doctors,
  initialPatient = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doctors: DoctorOption[];
  initialPatient?: PickedPatient | null;
}) {
  const router = useRouter();
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [doctorId, setDoctorId] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time the dialog opens
    setPatient(initialPatient);
    // Most small clinics have one doctor: pick them so check-in is one tap.
    setDoctorId(doctors.length === 1 ? doctors[0]!.id : "");
    setReason("");
    setErrors({});
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the dialog opens
  }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!patient) local.patientId = "Select a patient";
    if (!doctorId) local.doctorId = "Select a doctor";
    if (Object.keys(local).length) return setErrors(local);
    startTransition(async () => {
      const res = await walkInAction({ patientId: patient!.id, doctorId, reason });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      toast.success(`${patient!.fullName} checked in`, { description: `Token ${res.data.tokenNumber}` });
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Walk-in check-in</DialogTitle>
            <DialogDescription>For patients without an appointment. A queue token is generated automatically.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <FormError message={formError} />
            <FormField label="Patient" error={errors.patientId} required>
              <PatientPicker value={patient} onChange={setPatient} invalid={!!errors.patientId} onRegisterNew={() => setRegisterOpen(true)} />
            </FormField>
            <FormField label="Doctor" error={errors.doctorId} required>
              <Select value={doctorId} onValueChange={setDoctorId}>
                <SelectTrigger className="w-full" aria-invalid={!!errors.doctorId}>
                  <SelectValue placeholder="Select doctor">{doctors.find((d) => d.id === doctorId)?.name}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {doctors.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name} <span className="text-muted-foreground">· {d.specialization}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Reason for visit" htmlFor="walkin-reason" error={errors.reason}>
              <Textarea id="walkin-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" /> : null}
                Check in
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <PatientFormDialog
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        onCreated={(p) => setPatient({ id: p.id, patientCode: p.patientCode, fullName: p.fullName, mobile: p.mobile })}
      />
    </>
  );
}
