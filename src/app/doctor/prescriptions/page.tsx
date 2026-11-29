import type { Metadata } from "next";
import Link from "next/link";
import { Pill as PillIcon } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { listDoctorPrescriptions } from "@/server/services/prescriptions";
import { formatDateTime } from "@/lib/time";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Pill } from "@/components/shared/status-badge";
import { SearchBox } from "@/components/doctor/search-box";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Prescriptions" };

const TONE = { DRAFT: "amber", ISSUED: "green", SUPERSEDED: "slate" } as const;
const LABEL = { DRAFT: "Draft", ISSUED: "Issued", SUPERSEDED: "Superseded" } as const;

export default async function DoctorPrescriptionsPage({ searchParams }: PageProps<"/doctor/prescriptions">) {
  const actor = await requirePageAccess("doctorPanel.access");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const rows = await listDoctorPrescriptions(actor, { q });

  return (
    <>
      <PageHeader title="Prescriptions" description="Every prescription you have written, including drafts and superseded versions." />
      <div className="mb-4 max-w-sm">
        <SearchBox placeholder="Search patient name or ID" />
      </div>
      <Card className="gap-0 py-0">
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Patient</TableHead>
                <TableHead className="hidden md:table-cell">Diagnosis</TableHead>
                <TableHead>Version</TableHead>
                <TableHead className="hidden sm:table-cell">Date</TableHead>
                <TableHead className="pr-4 text-right">Open</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((rx) => (
                <TableRow key={rx.id}>
                  <TableCell className="pl-4">
                    <Link href={`/doctor/patients/${rx.patient.id}`} className="font-medium hover:text-primary hover:underline">
                      {rx.patient.fullName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {rx.patient.patientCode} · {rx._count.items} medicine{rx._count.items === 1 ? "" : "s"}
                    </span>
                  </TableCell>
                  <TableCell className="hidden max-w-64 truncate text-muted-foreground md:table-cell">{rx.consultation.diagnosis ?? "—"}</TableCell>
                  <TableCell>
                    <span className="mr-2 font-mono text-xs font-semibold">v{rx.version}</span>
                    <Pill tone={TONE[rx.status]}>{LABEL[rx.status]}</Pill>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDateTime(rx.issuedAt ?? rx.createdAt)}</TableCell>
                  <TableCell className="pr-4 text-right">
                    <span className="inline-flex gap-3 text-xs font-medium">
                      <Link href={`/doctor/consultations/${rx.consultation.appointmentId}`} className="text-primary hover:underline">
                        Consultation
                      </Link>
                      {rx.status !== "DRAFT" ? (
                        <a href={`/api/prescriptions/${rx.id}/pdf`} target="_blank" rel="noopener" className="text-primary hover:underline">
                          PDF
                        </a>
                      ) : null}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={PillIcon} title="No prescriptions yet" description="Prescriptions you write in a consultation appear here." />
        )}
      </Card>
    </>
  );
}
