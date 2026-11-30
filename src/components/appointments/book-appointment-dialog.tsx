"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, Loader2, Video } from "lucide-react";
import { toast } from "sonner";
import { createAppointmentAction } from "@/server/actions/clinic";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { PatientFormDialog } from "@/components/patients/patient-form-dialog";
import { PatientPicker, type PickedPatient } from "./patient-picker";
import { SlotPicker } from "./slot-picker";
import type { DoctorOption } from "./types";
import { cn } from "@/lib/utils";
import { formatDateKey, formatTimeKey } from "@/lib/time";

export function BookAppointmentDialog({
  open,
  onOpenChange,
  doctors,
  today,
  initialPatient,
  initialDoctorId,
  initialDate,
  followUpOf,
  onlineAllowed = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doctors: DoctorOption[];
  today: string;
  initialPatient?: PickedPatient | null;
  initialDoctorId?: string;
  initialDate?: string;
  /** When booking a follow-up: the completed visit it follows. */
  followUpOf?: { appointmentId: string } | null;
  /** False on plans without online consultations. */
  onlineAllowed?: boolean;
}) {
  const router = useRouter();
  const [patient, setPatient] = useState<PickedPatient | null>(initialPatient ?? null);
  const [doctorId, setDoctorId] = useState(initialDoctorId ?? "");
  const [date, setDate] = useState(initialDate ?? today);
  const [time, setTime] = useState("");
  const [type, setType] = useState<"IN_PERSON" | "ONLINE">("IN_PERSON");
  const [reason, setReason] = useState("");
  const [onlineMode, setOnlineMode] = useState<"AUDIO" | "VIDEO" | "CHAT" | "">("");
  const [meetingLink, setMeetingLink] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [slotsVersion, setSlotsVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time the dialog opens
    setPatient(initialPatient ?? null);
    setDoctorId(initialDoctorId ?? "");
    setDate(initialDate && initialDate >= today ? initialDate : today);
    setTime("");
    setType("IN_PERSON");
    setReason(followUpOf ? "Follow-up visit" : "");
    setOnlineMode("");
    setMeetingLink("");
    setErrors({});
    setFormError(null);
    // Reset only when the dialog opens, not when the page refreshes underneath it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const doctor = doctors.find((d) => d.id === doctorId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!patient) local.patientId = "Select a patient";
    if (!doctorId) local.doctorId = "Select a doctor";
    if (!time) local.time = "Select a time slot";
    if (type === "ONLINE" && !onlineMode) local.onlineMode = "Choose audio, video or chat";
    if (Object.keys(local).length) {
      setErrors(local);
      setFormError(null);
      return;
    }
    startTransition(async () => {
      const res = await createAppointmentAction({
        patientId: patient!.id,
        doctorId,
        date,
        time,
        type,
        reason,
        onlineMode: type === "ONLINE" ? onlineMode : undefined,
        meetingLink: type === "ONLINE" ? meetingLink : undefined,
        followUpOfId: followUpOf?.appointmentId,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        // The slot may have just been taken: refresh the slot list.
        setTime("");
        setSlotsVersion((v) => v + 1);
        return;
      }
      toast.success(res.message, {
        description: `${patient!.fullName} with ${doctor?.name} · ${formatDateKey(date)}, ${formatTimeKey(time)}`,
      });
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{followUpOf ? "Book follow-up" : "Book appointment"}</DialogTitle>
            <DialogDescription>
              {followUpOf
                ? "Linked to the patient's previous visit. Only the doctor's free slots can be booked."
                : "Only free slots in the doctor's schedule can be booked."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <FormError message={formError} />
            <FormField label="Patient" error={errors.patientId} required>
              <PatientPicker value={patient} onChange={setPatient} invalid={!!errors.patientId} onRegisterNew={() => setRegisterOpen(true)} />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Doctor" error={errors.doctorId} required>
                <Select
                  value={doctorId}
                  onValueChange={(v) => {
                    setDoctorId(v);
                    setTime("");
                    if (!doctors.find((d) => d.id === v)?.isAvailableOnline) setType("IN_PERSON");
                  }}
                >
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
              <FormField label="Date" htmlFor="appt-date" error={errors.date} required>
                <Input
                  id="appt-date"
                  type="date"
                  min={today}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setTime("");
                  }}
                  aria-invalid={!!errors.date}
                />
              </FormField>
            </div>

            {/* Online consultations are an extra feature: when it is off, every visit is in-person and the choice is hidden. */}
            {onlineAllowed ? (
            <FormField label="Appointment type" required>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Appointment type">
                {(
                  [
                    { v: "IN_PERSON", label: "In-person", icon: Building2, disabled: false },
                    { v: "ONLINE", label: "Online", icon: Video, disabled: doctor ? !doctor.isAvailableOnline : false },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    role="radio"
                    aria-checked={type === o.v}
                    disabled={o.disabled}
                    onClick={() => setType(o.v)}
                    className={cn(
                      "flex h-9 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors disabled:opacity-50",
                      type === o.v ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted",
                    )}
                  >
                    <o.icon className="size-4" /> {o.label}
                  </button>
                ))}
              </div>
            </FormField>
            ) : null}

            {type === "ONLINE" ? (
              <div className="grid gap-4 rounded-lg border bg-muted/40 p-3 sm:grid-cols-2">
                <FormField label="Consultation mode" error={errors.onlineMode} required>
                  <Select value={onlineMode} onValueChange={(v) => setOnlineMode(v as "AUDIO" | "VIDEO" | "CHAT")}>
                    <SelectTrigger className="w-full" aria-invalid={!!errors.onlineMode}>
                      <SelectValue placeholder="Audio, video or chat">
                        {onlineMode ? { AUDIO: "Audio call", VIDEO: "Video call", CHAT: "Chat" }[onlineMode] : undefined}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AUDIO">Audio call</SelectItem>
                      <SelectItem value="VIDEO">Video call</SelectItem>
                      <SelectItem value="CHAT">Chat</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label="Meeting link" htmlFor="meeting-link" error={errors.meetingLink} hint="Optional. Paste a Meet/Zoom/WhatsApp link.">
                  <Input
                    id="meeting-link"
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    value={meetingLink}
                    onChange={(e) => setMeetingLink(e.target.value)}
                    aria-invalid={!!errors.meetingLink}
                  />
                </FormField>
              </div>
            ) : null}

            <FormField label="Time slot" error={errors.time} required>
              <SlotPicker key={slotsVersion} doctorId={doctorId} date={date} value={time} onChange={setTime} invalid={!!errors.time} />
            </FormField>

            <FormField label="Reason for visit" htmlFor="reason" error={errors.reason}>
              <Textarea id="reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
            </FormField>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" /> : null}
                {followUpOf ? "Book follow-up" : "Book appointment"}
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
