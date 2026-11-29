"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cancelAppointmentAction } from "@/server/actions/clinic";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";

export type CancelTarget = { id: string; patientName: string; label: string };

export function CancelAppointmentDialog({ target, onOpenChange }: { target: CancelTarget | null; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clear reason for each new target
    if (target) setReason("");
  }, [target]);

  const confirm = () => {
    if (!target) return;
    startTransition(async () => {
      const res = await cancelAppointmentAction({ appointmentId: target.id, reason });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message, { description: `${target.patientName} · ${target.label}` });
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <AlertDialog open={!!target} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel this appointment?</AlertDialogTitle>
          <AlertDialogDescription>
            {target ? `${target.patientName}, ${target.label}. ` : null}
            The slot becomes free for other patients. The patient will be notified on WhatsApp if they have opted in.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FormField label="Reason" htmlFor="cancel-reason" hint="Optional, visible to staff only">
          <Textarea id="cancel-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Keep appointment</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Cancel appointment
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
