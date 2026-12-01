"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarPlus, MessageCircle } from "lucide-react";
import { formatMobile } from "@/lib/format";
import { formatDate, formatDateTime, toDateKey } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pill } from "@/components/shared/status-badge";
import { BookAppointmentDialog } from "@/components/appointments/book-appointment-dialog";
import type { DoctorOption } from "@/components/appointments/types";
import type { PickedPatient } from "@/components/appointments/patient-picker";

type Row = {
  key: string;
  consultationId: string | null;
  appointmentId: string | null;
  followUpDate: string;
  followUpLabel: string;
  visitDate: Date | null;
  overdue: boolean;
  patient: { id: string; fullName: string; patientCode: string; mobile: string; whatsappConsent: boolean };
  doctor: { id: string; user: { name: string } } | null;
  booked: { id: string; startsAt: Date; status: string } | null;
};

export function FollowUpsTable({ rows, doctors }: { rows: Row[]; doctors: DoctorOption[] }) {
  const [target, setTarget] = useState<Row | null>(null);
  const today = toDateKey();
  const patient: PickedPatient | null = target
    ? { id: target.patient.id, fullName: target.patient.fullName, patientCode: target.patient.patientCode, mobile: target.patient.mobile }
    : null;

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Due</TableHead>
            <TableHead>Patient</TableHead>
            <TableHead className="hidden md:table-cell">Doctor</TableHead>
            <TableHead className="hidden lg:table-cell">Last visit</TableHead>
            <TableHead className="pr-4 text-right">Follow-up visit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell className="pl-4 whitespace-nowrap">
                <span className="font-medium">{r.followUpLabel}</span>
                <span className="block">
                  {r.booked ? null : r.overdue ? <Pill tone="red">Overdue</Pill> : r.followUpDate === today ? <Pill tone="amber">Due today</Pill> : null}
                </span>
              </TableCell>
              <TableCell>
                <Link href={`/clinic/patients/${r.patient.id}`} className="font-medium hover:text-primary hover:underline">
                  {r.patient.fullName}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {r.patient.patientCode} · {formatMobile(r.patient.mobile)}
                  {r.patient.whatsappConsent ? (
                    <span className="ml-1 inline-flex items-center gap-0.5 text-green-700">
                      <MessageCircle className="size-3" /> WhatsApp
                    </span>
                  ) : null}
                </span>
              </TableCell>
              <TableCell className="hidden md:table-cell">{r.doctor?.user.name ?? <span className="text-muted-foreground">Set at the desk</span>}</TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">{r.visitDate ? formatDate(r.visitDate) : "—"}</TableCell>
              <TableCell className="pr-4 text-right">
                {r.booked ? (
                  <span className="inline-flex flex-col items-end">
                    <Pill tone="green">Booked</Pill>
                    <span className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(r.booked.startsAt)}</span>
                  </span>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setTarget(r)}>
                    <CalendarPlus /> Book follow-up
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <BookAppointmentDialog
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        doctors={doctors}
        today={today}
        initialPatient={patient}
        initialDoctorId={target?.doctor?.id ?? (doctors.length === 1 ? doctors[0]!.id : undefined)}
        initialDate={target && target.followUpDate >= today ? target.followUpDate : today}
        followUpOf={target?.appointmentId ? { appointmentId: target.appointmentId } : null}
      />
    </>
  );
}
