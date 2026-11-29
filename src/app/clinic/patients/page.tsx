import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, MessageCircle, Users } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { patientFilterSchema } from "@/lib/validation/schemas";
import { listPatients, PATIENT_PAGE_SIZE } from "@/server/services/patients";
import { computeAge, formatDate } from "@/lib/time";
import { formatMobile, titleCase } from "@/lib/format";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Pill } from "@/components/shared/status-badge";
import { PatientsToolbar } from "@/components/patients/patients-toolbar";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Patients" };

export default async function PatientsPage({ searchParams }: PageProps<"/clinic/patients">) {
  const actor = await requirePageAccess("clinicPanel.access");
  const raw = await searchParams;
  const filters = patientFilterSchema.parse({
    q: typeof raw.q === "string" ? raw.q : undefined,
    gender: typeof raw.gender === "string" ? raw.gender : undefined,
    consent: typeof raw.consent === "string" ? raw.consent : undefined,
    page: typeof raw.page === "string" ? raw.page : undefined,
  });
  const { rows, total, page, pageCount } = await listPatients(actor, filters);

  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (filters.q) sp.set("q", filters.q);
    if (filters.gender) sp.set("gender", filters.gender);
    if (filters.consent) sp.set("consent", filters.consent);
    sp.set("page", String(p));
    return `/clinic/patients?${sp.toString()}`;
  };
  const from = total === 0 ? 0 : (page - 1) * PATIENT_PAGE_SIZE + 1;
  const to = Math.min(page * PATIENT_PAGE_SIZE, total);

  return (
    <>
      <PageHeader title="Patients" description="Register patients, search records and view appointment history." />
      <div className="mb-4">
        <PatientsToolbar canCreate={can(actor.role, "patient.create")} />
      </div>

      <Card className="gap-0 py-0">
        {rows.length ? (
          <>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Patient</TableHead>
                  <TableHead className="hidden sm:table-cell">Age / Gender</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead className="hidden lg:table-cell">WhatsApp</TableHead>
                  <TableHead className="hidden md:table-cell">Last visit</TableHead>
                  <TableHead className="hidden lg:table-cell pr-4 text-right">Visits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => {
                  const age = computeAge(p);
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="pl-4">
                        <Link href={`/clinic/patients/${p.id}`} className="font-medium hover:text-primary hover:underline">
                          {p.fullName}
                        </Link>
                        <span className="block font-mono text-xs text-muted-foreground">{p.patientCode}</span>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        {age != null ? `${age} yrs` : "—"} · {titleCase(p.gender)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{formatMobile(p.mobile)}</TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {p.whatsappConsent ? (
                          <Pill tone="green">
                            <MessageCircle className="size-3" /> Opted in
                          </Pill>
                        ) : (
                          <Pill tone="slate">No consent</Pill>
                        )}
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground">
                        {p.appointments[0] ? formatDate(p.appointments[0].startsAt) : "No visits yet"}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell pr-4 text-right tabular-nums">{p._count.appointments}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
              <span>
                Showing {from}–{to} of {total}
              </span>
              <div className="flex items-center gap-2">
                {page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(page - 1)}>
                      <ChevronLeft /> Previous
                    </Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled>
                    <ChevronLeft /> Previous
                  </Button>
                )}
                <span className="hidden sm:inline">
                  Page {page} of {pageCount}
                </span>
                {page < pageCount ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(page + 1)}>
                      Next <ChevronRight />
                    </Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled>
                    Next <ChevronRight />
                  </Button>
                )}
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            icon={Users}
            title={filters.q || filters.gender || filters.consent ? "No patients match these filters" : "No patients yet"}
            description={filters.q ? `Nothing found for "${filters.q}". Try a mobile number or patient ID.` : "Register your first patient to get started."}
          />
        )}
      </Card>
    </>
  );
}
