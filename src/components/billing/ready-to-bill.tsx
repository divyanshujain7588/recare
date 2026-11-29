"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FilePlus2, Receipt } from "lucide-react";
import { formatPaise } from "@/lib/format";
import { formatDateTime } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { CreateInvoiceDialog } from "./create-invoice-dialog";

type Row = {
  id: string;
  startsAt: Date;
  type: "IN_PERSON" | "ONLINE";
  patient: { fullName: string; patientCode: string };
  doctor: { consultationFee: number; user: { name: string } };
};

/** Completed visits without an invoice. `initialBill` opens the dialog for one visit (from ?bill=). */
export function ReadyToBill({ rows, canCreate, initialBill }: { rows: Row[]; canCreate: boolean; initialBill: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [billing, setBilling] = useState<string | null>(canCreate ? initialBill : null);

  const close = (open: boolean) => {
    if (open) return;
    setBilling(null);
    if (params.get("bill")) {
      const next = new URLSearchParams(params.toString());
      next.delete("bill");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    }
  };

  return (
    <>
      {rows.length ? (
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{r.patient.fullName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {r.doctor.user.name} · {formatDateTime(r.startsAt)} · fee {formatPaise(r.doctor.consultationFee)}
                </p>
              </div>
              {canCreate ? (
                <Button size="sm" variant="outline" onClick={() => setBilling(r.id)}>
                  <FilePlus2 /> Bill
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Receipt} title="All visits are billed" description="Completed consultations without an invoice appear here." />
      )}
      <CreateInvoiceDialog appointmentId={billing} onOpenChange={close} />
    </>
  );
}
