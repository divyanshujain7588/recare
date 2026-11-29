"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CreditCard, Loader2, Smartphone, Undo2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { recordPaymentAction, reversePaymentAction } from "@/server/actions/clinic";
import { formatPaise } from "@/lib/format";
import { cn } from "@/lib/utils";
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

type Method = "CASH" | "UPI" | "CARD";
const METHODS: { v: Method; label: string; icon: typeof Banknote }[] = [
  { v: "CASH", label: "Cash", icon: Banknote },
  { v: "UPI", label: "UPI", icon: Smartphone },
  { v: "CARD", label: "Card", icon: CreditCard },
];

/** Records a payment against the outstanding balance. No payment gateway: staff confirm money received. */
export function RecordPaymentForm({ invoiceId, balance }: { invoiceId: string; balance: number }) {
  const router = useRouter();
  const [amount, setAmount] = useState(String(balance / 100));
  const [method, setMethod] = useState<Method>("CASH");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await recordPaymentAction({ invoiceId, amountRupees: amount, method, reference });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      setErrors({});
      setFormError(null);
      setReference("");
      toast.success(res.message, {
        description: res.data.balance > 0 ? `Balance due ${formatPaise(res.data.balance)}` : "Invoice fully paid",
      });
      router.refresh();
      setAmount(String(Math.max(res.data.balance, 0) / 100));
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <FormError message={formError} />
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment method">
        {METHODS.map((m) => (
          <button
            key={m.v}
            type="button"
            role="radio"
            aria-checked={method === m.v}
            onClick={() => setMethod(m.v)}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-lg border text-sm font-medium transition-colors",
              method === m.v ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted",
            )}
          >
            <m.icon className="size-4" /> {m.label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Amount (₹)" htmlFor="pay-amount" error={errors.amountRupees} hint={`Balance due ${formatPaise(balance)}`}>
          <Input id="pay-amount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!errors.amountRupees} />
        </FormField>
        <FormField label={method === "CASH" ? "Receipt note" : "Transaction reference"} htmlFor="pay-ref" error={errors.reference}>
          <Input
            id="pay-ref"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder={method === "UPI" ? "UPI ref. no." : method === "CARD" ? "Last 4 digits / slip no." : "Optional"}
          />
        </FormField>
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Wallet />}
        Record payment
      </Button>
    </form>
  );
}

/** Clinic Admin only (enforced on the server). The payment stays in history as Reversed. */
export function ReversePaymentButton({ paymentId, amount }: { paymentId: string; amount: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const res = await reversePaymentAction({ paymentId, reason });
      if (!res.ok) {
        setError(res.fieldErrors?.reason ?? res.error);
        return;
      }
      toast.success(res.message, { description: formatPaise(amount) });
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          setReason("");
          setError(null);
          setOpen(true);
        }}
      >
        <Undo2 /> Reverse
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reverse this payment of {formatPaise(amount)}?</AlertDialogTitle>
            <AlertDialogDescription>
              The payment stays in the history marked as reversed, and the invoice balance goes up by this amount. This is logged.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <FormField label="Reason" htmlFor="rev-reason" error={error ?? undefined} required>
            <Textarea id="rev-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Keep payment</AlertDialogCancel>
            <Button variant="destructive" onClick={confirm} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              Reverse payment
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
