import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AppointmentStatusBadge, AppointmentTypeLabel } from "@/components/shared/status-badge";
import { formatDate, formatTime } from "@/lib/time";
import type { AppointmentListItem } from "@/server/services/appointments";

/** Read-only appointment rows. Pass `renderActions` to add a trailing actions column. */
export function AppointmentsTable({
  rows,
  showDate = false,
  showDoctor = true,
  linkPatients = true,
  patientHrefBase = "/clinic/patients",
  renderActions,
}: {
  rows: AppointmentListItem[];
  showDate?: boolean;
  showDoctor?: boolean;
  linkPatients?: boolean;
  patientHrefBase?: string;
  renderActions?: (row: AppointmentListItem) => React.ReactNode;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-4">{showDate ? "Date & time" : "Time"}</TableHead>
          <TableHead>Patient</TableHead>
          {showDoctor ? <TableHead className="hidden md:table-cell">Doctor</TableHead> : null}
          <TableHead className="hidden sm:table-cell">Type</TableHead>
          <TableHead>Status</TableHead>
          {renderActions ? <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((a) => (
          <TableRow key={a.id}>
            <TableCell className="pl-4 whitespace-nowrap">
              {showDate ? <span className="block text-xs text-muted-foreground">{formatDate(a.startsAt)}</span> : null}
              <span className="font-medium tabular-nums">{formatTime(a.startsAt)}</span>
              {a.source === "WALK_IN" ? <span className="ml-1.5 text-xs text-muted-foreground">walk-in</span> : null}
            </TableCell>
            <TableCell className="min-w-40">
              {linkPatients ? (
                <Link href={`${patientHrefBase}/${a.patient.id}`} className="font-medium hover:text-primary hover:underline">
                  {a.patient.fullName}
                </Link>
              ) : (
                <span className="font-medium">{a.patient.fullName}</span>
              )}
              <span className="block text-xs text-muted-foreground">
                {a.patient.patientCode}
                {a.queueEntry ? ` · Token ${a.queueEntry.tokenNumber}` : ""}
              </span>
            </TableCell>
            {showDoctor ? (
              <TableCell className="hidden md:table-cell">
                <span className="block">{a.doctor.user.name}</span>
                <span className="block text-xs text-muted-foreground">{a.doctor.specialization}</span>
              </TableCell>
            ) : null}
            <TableCell className="hidden sm:table-cell">
              <AppointmentTypeLabel type={a.type} mode={a.onlineMode} />
            </TableCell>
            <TableCell>
              <AppointmentStatusBadge status={a.status} />
            </TableCell>
            {renderActions ? <TableCell className="pr-4 text-right">{renderActions(a)}</TableCell> : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
