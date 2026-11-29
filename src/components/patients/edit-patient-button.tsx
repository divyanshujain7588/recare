"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PatientFormDialog, type PatientFormValues } from "./patient-form-dialog";

export function EditPatientButton({ patientId, initial }: { patientId: string; initial: PatientFormValues }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Pencil /> Edit details
      </Button>
      <PatientFormDialog open={open} onOpenChange={setOpen} patientId={patientId} initial={initial} />
    </>
  );
}
