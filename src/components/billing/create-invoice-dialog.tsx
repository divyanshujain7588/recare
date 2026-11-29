"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createInvoiceAction, getInvoiceDefaultsAction } from "@/server/actions/clinic";
import { computeInvoiceTotals, rupeesToPaise } from "@/lib/billing";
import { formatPaise } from "@/lib/format";
import { formatDateTime } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError, FormField } from "@/components/shared/form-field";

type Kind = "CONSULTATION" | "PROCEDURE" | "MEDICINE" | "OTHER";
type Line = { key: number; kind: Kind; description: string; quantity: string; unitPriceRupees: string };
const KIND_LABEL: Record<Kind, string> = { CONSULTATION: "Consultation", PROCEDURE: "Procedure", MEDICINE: "Medicine", OTHER: "Other" };

type Defaults = {
  id: string;
  status: string;
  startsAt: Date;
  type: "IN_PERSON" | "ONLINE";
  invoice: { id: string } | null;
  patient: { fullName: string; patientCode: string };
  doctor: { consultationFee: number; user: { name: string } };
};

let keySeq = 1;

export function CreateInvoiceDialog({ appointmentId, onOpenChange }: { appointmentId: string | null; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState("0");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!appointmentId) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset and load defaults for the chosen visit
    setDefaults(null);
    setLoadError(null);
    setErrors({});
    setFormError(null);
    setDiscount("0");
    setNotes("");
    getInvoiceDefaultsAction(appointmentId).then((res) => {
      if (cancelled) return;
      if (!res.ok) return setLoadError(res.error);
      setDefaults(res.data);
      setLines([
        {
          key: keySeq++,
          kind: "CONSULTATION",
          description: `${res.data.type === "ONLINE" ? "Online consultation" : "Consultation"} - ${res.data.doctor.user.name}`,
          quantity: "1",
          unitPriceRupees: String(res.data.doctor.consultationFee / 100),
        },
      ]);
    });
    return () => {
      cancelled = true;
    };
  }, [appointmentId]);

  // Live totals with the same arithmetic the server uses.
  const preview = useMemo(() => {
    try {
      const t = computeInvoiceTotals(
        lines.map((l) => ({ quantity: Number(l.quantity), unitPrice: rupeesToPaise(Number(l.unitPriceRupees || 0)) })),
        rupeesToPaise(Number(discount || 0)),
      );
      return { ok: true as const, ...t };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  }, [lines, discount]);

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!appointmentId) return;
    startTransition(async () => {
      const res = await createInvoiceAction({
        appointmentId,
        items: lines.map((l) => ({ kind: l.kind, description: l.description, quantity: l.quantity, unitPriceRupees: l.unitPriceRupees })),
        discountRupees: discount || 0,
        notes,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      toast.success(res.message, { description: `${res.data.invoiceNumber} · ${formatPaise(res.data.total)}` });
      onOpenChange(false);
      router.push(`/clinic/billing/${res.data.id}`);
    });
  };

  return (
    <Dialog open={!!appointmentId} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create invoice</DialogTitle>
          <DialogDescription>
            {defaults
              ? `${defaults.patient.fullName} (${defaults.patient.patientCode}) · ${defaults.doctor.user.name} · ${formatDateTime(new Date(defaults.startsAt))}`
              : "Loading visit details..."}
          </DialogDescription>
        </DialogHeader>
        {loadError ? (
          <FormError message={loadError} />
        ) : !defaults ? (
          <div className="space-y-2">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : defaults.invoice ? (
          <FormError message="This visit already has an invoice." />
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <FormError message={formError} />
            <div className="space-y-2">
              <div className="hidden grid-cols-[130px_1fr_64px_100px_100px_32px] gap-2 text-xs font-medium text-muted-foreground sm:grid">
                <span>Type</span>
                <span>Description</span>
                <span className="text-right">Qty</span>
                <span className="text-right">Rate (₹)</span>
                <span className="text-right">Amount</span>
                <span />
              </div>
              {lines.map((l, i) => {
                const amount = Number(l.quantity) * rupeesToPaise(Number(l.unitPriceRupees || 0));
                return (
                  <div key={l.key} className="grid grid-cols-2 gap-2 rounded-md border p-2 sm:grid-cols-[130px_1fr_64px_100px_100px_32px] sm:items-start sm:border-0 sm:p-0">
                    <Select value={l.kind} onValueChange={(v) => update(l.key, { kind: v as Kind })}>
                      <SelectTrigger className="w-full" aria-label="Line type">
                        <SelectValue>{KIND_LABEL[l.kind]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                          <SelectItem key={k} value={k}>
                            {KIND_LABEL[k]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      value={l.description}
                      onChange={(e) => update(l.key, { description: e.target.value })}
                      placeholder="Description"
                      aria-label="Description"
                      aria-invalid={!!errors[`items.${i}.description`]}
                      className="col-span-2 sm:col-span-1"
                    />
                    <Input
                      type="number"
                      min={1}
                      value={l.quantity}
                      onChange={(e) => update(l.key, { quantity: e.target.value })}
                      aria-label="Quantity"
                      aria-invalid={!!errors[`items.${i}.quantity`]}
                      className="text-right"
                    />
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={l.unitPriceRupees}
                      onChange={(e) => update(l.key, { unitPriceRupees: e.target.value })}
                      aria-label="Rate in rupees"
                      aria-invalid={!!errors[`items.${i}.unitPriceRupees`]}
                      className="text-right"
                    />
                    <span className="flex h-8 items-center justify-end text-sm tabular-nums">
                      {Number.isFinite(amount) ? formatPaise(amount) : "-"}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                      disabled={lines.length === 1}
                      aria-label="Remove line"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                );
              })}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLines((ls) => [...ls, { key: keySeq++, kind: "OTHER", description: "", quantity: "1", unitPriceRupees: "0" }])}
              >
                <Plus /> Add line item
              </Button>
              {errors.items ? <p className="text-xs text-destructive">{errors.items}</p> : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Notes" htmlFor="inv-notes" error={errors.notes}>
                <Textarea id="inv-notes" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, printed on the invoice" />
              </FormField>
              <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="tabular-nums">{preview.ok ? formatPaise(preview.subtotal) : "-"}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="inv-discount" className="text-muted-foreground">
                    Discount (₹)
                  </label>
                  <Input
                    id="inv-discount"
                    type="number"
                    min={0}
                    step="0.01"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="h-7 w-28 text-right"
                    aria-invalid={!!errors.discountRupees}
                  />
                </div>
                <div className="flex justify-between border-t pt-2 font-semibold">
                  <span>Total</span>
                  <span className="tabular-nums">{preview.ok ? formatPaise(preview.total) : "-"}</span>
                </div>
                {!preview.ok ? <p className="text-xs text-destructive">{preview.error}</p> : null}
                {errors.discountRupees ? <p className="text-xs text-destructive">{errors.discountRupees}</p> : null}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !preview.ok}>
                {pending ? <Loader2 className="animate-spin" /> : null}
                Create invoice
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
