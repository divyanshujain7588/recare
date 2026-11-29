import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Users } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { listDoctorPatients } from "@/server/services/consultations";
import { computeAge, formatDate } from "@/lib/time";
import { titleCase } from "@/lib/format";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { SearchBox } from "@/components/doctor/search-box";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Patients & records" };

export default async function DoctorPatientsPage({ searchParams }: PageProps<"/doctor/patients">) {
  const actor = await requirePageAccess("doctorPanel.access");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const rows = await listDoctorPatients(actor, q);

  return (
    <>
      <PageHeader title="Patients & records" description="Patients who have an appointment with you. Medical records are visible to doctors only." />
      <div className="mb-4 max-w-sm">
        <SearchBox placeholder="Search name, mobile or patient ID" />
      </div>
      <Card className="gap-0 py-0">
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Patient</TableHead>
                <TableHead className="hidden sm:table-cell">Age / Gender</TableHead>
                <TableHead className="hidden md:table-cell">Chronic conditions</TableHead>
                <TableHead className="hidden md:table-cell">Last visit with you</TableHead>
                <TableHead className="pr-4 text-right">Consultations</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => {
                const age = computeAge(p);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="pl-4">
                      <Link href={`/doctor/patients/${p.id}`} className="font-medium hover:text-primary hover:underline">
                        {p.fullName}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {p.patientCode}
                        {p.medicalHistory?.allergies ? (
                          <span className="ml-1.5 inline-flex items-center gap-0.5 text-red-700">
                            <AlertTriangle className="size-3" /> Allergies
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {age != null ? `${age} yrs` : "—"} · {titleCase(p.gender)}
                    </TableCell>
                    <TableCell className="hidden max-w-56 truncate text-muted-foreground md:table-cell">
                      {p.medicalHistory?.chronicConditions ?? "—"}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {p.appointments[0] ? formatDate(p.appointments[0].startsAt) : "—"}
                    </TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{p._count.consultations}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={Users} title={q ? `No patients match "${q}"` : "No patients yet"} />
        )}
      </Card>
    </>
  );
}
