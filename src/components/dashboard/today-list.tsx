"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { AppointmentStatus } from "@prisma/client";
import { checkInAction } from "@/server/actions/clinic";
import { formatPaise } from "@/lib/format";
import { AppointmentStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";

export type TodayRow = {
  id: string;
  time: string;
  status: AppointmentStatus;
  token: number | null;
  patient: { id: string; fullName: string; patientCode: string };
  doctorName: string;
  online: boolean;
  bill: { id: string; due: number } | null;
};

/** Today's visits as simple rows: one clear next step per patient (check in, or collect the bill). */
export function TodayList({ rows, canCheckIn, canBill }: { rows: TodayRow[]; canCheckIn: boolean; canBill: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const checkIn = (id: string) =>
    startTransition(async () => {
      const res = await checkInAction({ appointmentId: id });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Checked in. The doctor's queue is updated.");
        router.refresh();
      }
    });

  return (
    <ul className="divide-y">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-3 px-4 py-3">
          <span className="w-[4.25rem] shrink-0 text-sm font-semibold whitespace-nowrap tabular-nums sm:w-[4.75rem]">{r.time}</span>
          <div className="min-w-0 flex-1">
            <Link href={`/clinic/patients/${r.patient.id}`} className="block truncate font-medium hover:text-primary hover:underline">
              {r.patient.fullName}
            </Link>
            <span className="block truncate text-xs text-muted-foreground">
              {r.doctorName}
              {r.online ? " · Online" : ""}
              {r.token ? ` · Token ${r.token}` : ""}
            </span>
            <span className="mt-1 block sm:hidden">
              <AppointmentStatusBadge status={r.status} />
            </span>
          </div>
          <span className="hidden sm:block">
            <AppointmentStatusBadge status={r.status} />
          </span>
          <div className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center">
            {r.status === "BOOKED" && canCheckIn ? (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => checkIn(r.id)}>
                {pending ? <Loader2 className="animate-spin" /> : null}
                Check in
              </Button>
            ) : null}
            {r.bill && r.bill.due > 0 && canBill ? (
              <Button asChild size="sm">
                <Link href={`/clinic/billing/${r.bill.id}`}>Collect {formatPaise(r.bill.due)}</Link>
              </Button>
            ) : r.status === "COMPLETED" && !r.bill && canBill ? (
              <Button asChild size="sm" variant="outline">
                <Link href="/clinic/billing">Make bill</Link>
              </Button>
            ) : r.bill && canBill ? (
              <Link href={`/clinic/billing/${r.bill.id}`} className="px-2 text-xs font-medium text-green-700 hover:underline">
                Paid
              </Link>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
