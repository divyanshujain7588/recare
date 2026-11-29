"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { saveMedicalHistoryAction } from "@/server/actions/doctor";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FormError, FormField } from "@/components/shared/form-field";

type History = {
  allergies: string | null;
  chronicConditions: string | null;
  currentMedications: string | null;
  pastSurgeries: string | null;
  familyHistory: string | null;
  notes: string | null;
};
const FIELDS: { key: keyof History; label: string }[] = [
  { key: "allergies", label: "Allergies" },
  { key: "chronicConditions", label: "Chronic conditions" },
  { key: "currentMedications", label: "Current medications" },
  { key: "pastSurgeries", label: "Past surgeries / hospitalisations" },
  { key: "familyHistory", label: "Family history" },
  { key: "notes", label: "Other notes" },
];

/** Doctor-only medical history. Allergies are always shown prominently. */
export function MedicalHistoryCard({ patientId, history }: { patientId: string; history: History | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<keyof History, string>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, history?.[f.key] ?? ""])) as Record<keyof History, string>,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      const res = await saveMedicalHistoryAction({ patientId, ...values });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      setEditing(false);
      toast.success(res.message);
      router.refresh();
    });

  if (editing) {
    return (
      <div className="space-y-3">
        <FormError message={error} />
        {FIELDS.map((f) => (
          <FormField key={f.key} label={f.label} htmlFor={`mh-${f.key}`}>
            <Textarea id={`mh-${f.key}`} rows={2} value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
          </FormField>
        ))}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setEditing(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={save} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Save history
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {history?.allergies ? (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-semibold">Allergies: </span>
            {history.allergies}
          </span>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No known allergies recorded.</p>
      )}
      <dl className="space-y-2 text-sm">
        {FIELDS.filter((f) => f.key !== "allergies").map((f) => (
          <div key={f.key}>
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="whitespace-pre-line">{history?.[f.key] || "—"}</dd>
          </div>
        ))}
      </dl>
      <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
        <Pencil /> Edit history
      </Button>
    </div>
  );
}
