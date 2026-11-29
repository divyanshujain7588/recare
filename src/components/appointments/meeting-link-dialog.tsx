"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { setMeetingLinkAction } from "@/server/actions/clinic";
import { doctorSetMeetingLinkAction } from "@/server/actions/doctor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError, FormField } from "@/components/shared/form-field";

export type MeetingLinkTarget = { appointmentId: string; patientName: string; current: string | null };

/** Add or change the manually supplied meeting link of an online appointment. */
export function MeetingLinkDialog({
  target,
  onOpenChange,
  as = "clinic",
}: {
  target: MeetingLinkTarget | null;
  onOpenChange: (open: boolean) => void;
  as?: "clinic" | "doctor";
}) {
  const router = useRouter();
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!target) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the current link when the dialog opens
    setLink(target.current ?? "");
    setError(null);
  }, [target]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    startTransition(async () => {
      const action = as === "doctor" ? doctorSetMeetingLinkAction : setMeetingLinkAction;
      const res = await action({ appointmentId: target.appointmentId, meetingLink: link });
      if (!res.ok) {
        setError(res.fieldErrors?.meetingLink ?? res.error);
        return;
      }
      toast.success(res.message);
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Meeting link</DialogTitle>
          <DialogDescription>
            {target ? `Online consultation with ${target.patientName}. ` : null}
            Paste a link from any meeting tool. ClinicDesk does not host calls.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4" noValidate>
          <FormError message={error} />
          <FormField label="Link" htmlFor="ml-link" hint="Leave empty to remove the link">
            <Input id="ml-link" type="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              Save link
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
