"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Eye, FilePen, Loader2, Plus, Save, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  discardPrescriptionDraftAction,
  issuePrescriptionAction,
  revisePrescriptionAction,
  savePrescriptionDraftAction,
} from "@/server/actions/doctor";
import { addDays, formatDate, formatDateTime, toDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Pill } from "@/components/shared/status-badge";
import { FormError, FormField } from "@/components/shared/form-field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Item = { medicineName: string; dosage: string; frequency: string; durationDays: number; timing: string | null; instructions: string | null };
export type PrescriptionData = {
  id: string;
  version: number;
  status: "DRAFT" | "ISSUED" | "SUPERSEDED";
  advice: string | null;
  followUpDate: string | null;
  followUpNotes: string | null;
  issuedAt: Date | null;
  createdAt: Date;
  items: (Item & { id: string })[];
};
type Row = { key: number; medicineName: string; dosage: string; frequency: string; durationDays: string; timing: string; instructions: string };

type Header = {
  clinic: { name: string; phone: string; addressLine: string | null; city: string | null };
  doctor: { name: string; specialization: string; qualification: string | null; registrationNumber: string | null };
  patient: { fullName: string; patientCode: string; ageGender: string };
  diagnosis: string | null;
};

const FREQUENCIES = ["1-0-1", "1-0-0", "0-0-1", "1-1-1", "0-1-0", "1-1-1-1", "Once a week", "SOS (as needed)"];
const TIMINGS = ["After food", "Before food", "With food", "Empty stomach", "At bedtime"];

let seq = 1;
const emptyRow = (): Row => ({ key: seq++, medicineName: "", dosage: "", frequency: "", durationDays: "", timing: "After food", instructions: "" });
const toRows = (items: Item[]): Row[] =>
  items.map((i) => ({
    key: seq++,
    medicineName: i.medicineName,
    dosage: i.dosage,
    frequency: i.frequency,
    durationDays: String(i.durationDays),
    timing: i.timing ?? "",
    instructions: i.instructions ?? "",
  }));

const STATUS_PILL = {
  DRAFT: <Pill tone="amber">Draft</Pill>,
  ISSUED: <Pill tone="green">Issued</Pill>,
  SUPERSEDED: <Pill tone="slate">Superseded</Pill>,
};

export function PrescriptionBuilder({
  appointmentId,
  prescriptions,
  header,
  defaultFollowUp,
  canWrite,
}: {
  appointmentId: string;
  prescriptions: PrescriptionData[];
  header: Header;
  defaultFollowUp: string | null;
  canWrite: boolean;
}) {
  const router = useRouter();
  const draft = prescriptions.find((p) => p.status === "DRAFT") ?? null;
  const issued = prescriptions.find((p) => p.status === "ISSUED") ?? null;
  const editing = canWrite && (!!draft || !issued);

  const [rows, setRows] = useState<Row[]>(() => (draft ? toRows(draft.items) : [emptyRow()]));
  const [advice, setAdvice] = useState(draft?.advice ?? "");
  const [followUpDate, setFollowUpDate] = useState(draft?.followUpDate ?? defaultFollowUp ?? "");
  const [followUpNotes, setFollowUpNotes] = useState(draft?.followUpNotes ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [pending, startTransition] = useTransition();
  const [loadedDraftId, setLoadedDraftId] = useState(draft?.id ?? null);

  // When a new draft appears (after "Revise"), load its contents into the editor.
  if ((draft?.id ?? null) !== loadedDraftId) {
    setLoadedDraftId(draft?.id ?? null);
    if (draft) {
      setRows(toRows(draft.items));
      setAdvice(draft.advice ?? "");
      setFollowUpDate(draft.followUpDate ?? defaultFollowUp ?? "");
      setFollowUpNotes(draft.followUpNotes ?? "");
    } else {
      setRows([emptyRow()]);
    }
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const payload = () => ({
    appointmentId,
    items: rows.map((r) => ({
      medicineName: r.medicineName,
      dosage: r.dosage,
      frequency: r.frequency,
      durationDays: r.durationDays,
      timing: r.timing,
      instructions: r.instructions,
    })),
    advice,
    followUpDate,
    followUpNotes,
  });

  const saveDraft = async () => {
    const res = await savePrescriptionDraftAction(payload());
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {});
      setFormError(res.error);
      return null;
    }
    setErrors({});
    setFormError(null);
    return res.data.id;
  };

  const onSave = () =>
    startTransition(async () => {
      const id = await saveDraft();
      if (id) {
        toast.success("Prescription draft saved");
        router.refresh();
      }
    });

  const onIssue = () =>
    startTransition(async () => {
      const id = await saveDraft();
      setConfirmIssue(false);
      if (!id) return;
      const res = await issuePrescriptionAction({ prescriptionId: id });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      toast.success(`Prescription v${res.data.version} issued`, {
        description: res.data.superseded ? "The previous version is now marked superseded." : "Queued for WhatsApp once the integration is live.",
      });
      router.refresh();
    });

  const onRevise = () =>
    startTransition(async () => {
      if (!issued) return;
      const res = await revisePrescriptionAction({ prescriptionId: issued.id });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Correction started", { description: "Edit and issue the new version. The issued one is not changed." });
        router.refresh();
      }
    });

  const onDiscard = () =>
    startTransition(async () => {
      if (!draft) return;
      const res = await discardPrescriptionDraftAction({ prescriptionId: draft.id });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(res.message);
        router.refresh();
      }
    });

  const previewData: PrescriptionData | null = editing
    ? {
        id: "preview",
        version: draft?.version ?? (issued ? issued.version + 1 : 1),
        status: "DRAFT",
        advice: advice || null,
        followUpDate: followUpDate || null,
        followUpNotes: followUpNotes || null,
        issuedAt: null,
        createdAt: new Date(),
        items: rows
          .filter((r) => r.medicineName)
          .map((r) => ({
            id: String(r.key),
            medicineName: r.medicineName,
            dosage: r.dosage,
            frequency: r.frequency,
            durationDays: Number(r.durationDays) || 0,
            timing: r.timing || null,
            instructions: r.instructions || null,
          })),
      }
    : issued;

  return (
    <div className="space-y-5">
      {!canWrite ? (
        <p className="text-sm text-muted-foreground">Start the consultation to write a prescription.</p>
      ) : editing ? (
        <>
          <FormError message={formError} />
          {draft && issued ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Editing version {draft.version}, a correction of issued version {issued.version}. The issued version stays unchanged until this one is issued.
            </p>
          ) : null}
          <datalist id="rx-frequencies">
            {FREQUENCIES.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
          <div className="space-y-3">
            {rows.map((r, i) => (
              <div key={r.key} className="rounded-lg border p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">Medicine {i + 1}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    disabled={rows.length === 1}
                    aria-label={`Remove medicine ${i + 1}`}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                  <FormField label="Medicine name" error={errors[`items.${i}.medicineName`]} className="col-span-2 sm:col-span-3">
                    <Input value={r.medicineName} onChange={(e) => update(r.key, { medicineName: e.target.value })} placeholder="e.g. Paracetamol 650" />
                  </FormField>
                  <FormField label="Dosage" error={errors[`items.${i}.dosage`]} className="sm:col-span-1">
                    <Input value={r.dosage} onChange={(e) => update(r.key, { dosage: e.target.value })} placeholder="650 mg" />
                  </FormField>
                  <FormField label="Frequency" error={errors[`items.${i}.frequency`]} className="sm:col-span-1">
                    <Input list="rx-frequencies" value={r.frequency} onChange={(e) => update(r.key, { frequency: e.target.value })} placeholder="1-0-1" />
                  </FormField>
                  <FormField label="Days" error={errors[`items.${i}.durationDays`]} className="sm:col-span-1">
                    <Input type="number" min={1} max={365} value={r.durationDays} onChange={(e) => update(r.key, { durationDays: e.target.value })} placeholder="5" />
                  </FormField>
                  <FormField label="Timing" className="sm:col-span-2">
                    <select
                      value={r.timing}
                      onChange={(e) => update(r.key, { timing: e.target.value })}
                      className="h-8 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <option value="">—</option>
                      {TIMINGS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Instructions" error={errors[`items.${i}.instructions`]} className="col-span-2 sm:col-span-4">
                    <Input value={r.instructions} onChange={(e) => update(r.key, { instructions: e.target.value })} placeholder="Optional" />
                  </FormField>
                </div>
              </div>
            ))}
            {errors.items ? <p className="text-xs text-destructive">{errors.items}</p> : null}
            <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, emptyRow()])} disabled={rows.length >= 30}>
              <Plus /> Add medicine
            </Button>
          </div>

          <FormField label="General advice" htmlFor="rx-advice" error={errors.advice}>
            <Textarea id="rx-advice" rows={2} value={advice} onChange={(e) => setAdvice(e.target.value)} placeholder="Diet, rest, precautions" />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Follow-up date" htmlFor="rx-fu" error={errors.followUpDate}>
              <Input id="rx-fu" type="date" min={addDays(toDateKey(), 1)} value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
            </FormField>
            <FormField label="Follow-up notes" htmlFor="rx-fun" error={errors.followUpNotes}>
              <Input id="rx-fun" value={followUpNotes} onChange={(e) => setFollowUpNotes(e.target.value)} placeholder="e.g. Bring blood test reports" />
            </FormField>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
            {draft ? (
              <Button variant="ghost" onClick={onDiscard} disabled={pending}>
                <Trash2 /> Discard draft
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setPreview(true)}>
              <Eye /> Preview
            </Button>
            <Button variant="outline" onClick={onSave} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Save />}
              Save draft
            </Button>
            <Button onClick={() => setConfirmIssue(true)} disabled={pending}>
              <Send /> Issue prescription
            </Button>
          </div>
        </>
      ) : issued ? (
        <div className="space-y-3">
          <PrescriptionSheet data={issued} header={header} compact />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onRevise} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <FilePen />}
              Correct (new version)
            </Button>
            <Button asChild>
              <a href={`/api/prescriptions/${issued.id}/pdf`} target="_blank" rel="noopener">
                <Download /> Download PDF
              </a>
            </Button>
          </div>
        </div>
      ) : null}

      {prescriptions.length ? (
        <div>
          <p className="mb-2 text-sm font-medium">Version history</p>
          <ul className="divide-y rounded-lg border">
            {prescriptions.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="font-mono text-xs font-semibold">v{p.version}</span>
                {STATUS_PILL[p.status]}
                <span className="text-muted-foreground">
                  {p.issuedAt ? `Issued ${formatDateTime(p.issuedAt)}` : `Started ${formatDateTime(p.createdAt)}`} · {p.items.length} medicine
                  {p.items.length === 1 ? "" : "s"}
                </span>
                {p.status !== "DRAFT" ? (
                  <a href={`/api/prescriptions/${p.id}/pdf`} target="_blank" rel="noopener" className="ml-auto text-xs font-medium text-primary hover:underline">
                    PDF
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Prescription preview</DialogTitle>
            <DialogDescription>This is how the issued prescription will read. Nothing is saved from this view.</DialogDescription>
          </DialogHeader>
          {previewData ? <PrescriptionSheet data={previewData} header={header} /> : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmIssue} onOpenChange={setConfirmIssue}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Issue this prescription?</AlertDialogTitle>
            <AlertDialogDescription>
              Once issued it cannot be edited. Corrections create a new version{issued ? `, and version ${issued.version} will be marked superseded` : ""}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Keep editing</AlertDialogCancel>
            <Button onClick={onIssue} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Send />}
              Issue
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** On-screen prescription layout, used for the preview and the issued view. */
export function PrescriptionSheet({ data, header, compact = false }: { data: PrescriptionData; header: Header; compact?: boolean }) {
  return (
    <div className={cn("rounded-lg border bg-card text-sm", compact ? "p-4" : "p-6")}>
      {!compact ? (
        <div className="mb-4 flex flex-wrap justify-between gap-2 border-b-2 border-primary pb-3">
          <div>
            <p className="text-base font-semibold text-primary">{header.clinic.name}</p>
            <p className="text-xs text-muted-foreground">{[header.clinic.addressLine, header.clinic.city].filter(Boolean).join(", ")}</p>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">Prescription v{data.version}</p>
            <p>{data.issuedAt ? formatDate(data.issuedAt) : "Not issued yet"}</p>
          </div>
        </div>
      ) : null}
      {!compact ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="font-medium">{header.doctor.name}</p>
            <p className="text-xs text-muted-foreground">
              {[header.doctor.qualification, header.doctor.specialization, header.doctor.registrationNumber ? `Reg. ${header.doctor.registrationNumber}` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="sm:text-right">
            <p className="font-medium">{header.patient.fullName}</p>
            <p className="text-xs text-muted-foreground">
              {header.patient.patientCode} · {header.patient.ageGender}
            </p>
          </div>
        </div>
      ) : null}
      {header.diagnosis && !compact ? (
        <p className="mb-3">
          <span className="text-xs font-semibold text-muted-foreground uppercase">Diagnosis </span>
          {header.diagnosis}
        </p>
      ) : null}
      <table className="w-full text-left">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="py-1.5 pr-2 font-medium">Medicine</th>
            <th className="py-1.5 pr-2 font-medium">Dosage</th>
            <th className="py-1.5 pr-2 font-medium">Frequency</th>
            <th className="py-1.5 pr-2 font-medium">Days</th>
            <th className="py-1.5 font-medium">Timing / instructions</th>
          </tr>
        </thead>
        <tbody>
          {data.items.length ? (
            data.items.map((it) => (
              <tr key={it.id} className="border-b last:border-0">
                <td className="py-1.5 pr-2 font-medium">{it.medicineName}</td>
                <td className="py-1.5 pr-2">{it.dosage}</td>
                <td className="py-1.5 pr-2">{it.frequency}</td>
                <td className="py-1.5 pr-2 tabular-nums">{it.durationDays}</td>
                <td className="py-1.5 text-muted-foreground">{[it.timing, it.instructions].filter(Boolean).join(". ") || "—"}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={5} className="py-3 text-center text-muted-foreground">
                No medicines added yet
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {data.advice ? (
        <p className="mt-3">
          <span className="text-xs font-semibold text-muted-foreground uppercase">Advice </span>
          {data.advice}
        </p>
      ) : null}
      {data.followUpDate || data.followUpNotes ? (
        <p className="mt-2">
          <span className="text-xs font-semibold text-muted-foreground uppercase">Follow-up </span>
          {[data.followUpDate ? formatDate(new Date(`${data.followUpDate}T00:00:00Z`)) : null, data.followUpNotes].filter(Boolean).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
