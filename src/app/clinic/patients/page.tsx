import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, ChevronLeft, ChevronRight, Users } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { patientFilterSchema } from "@/lib/validation/schemas";
import { listPatients, PATIENT_PAGE_SIZE } from "@/server/services/patients";
import { computeAge, formatDate, formatDateKey, toDateKey } from "@/lib/time";
import { formatMobile, formatPaise } from "@/lib/format";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { PatientsToolbar } from "@/components/patients/patients-toolbar";
import { QuickAddPatient } from "@/components/patients/quick-add-patient";
import { featureOn } from "@/lib/plans";
import { geminiConfigured } from "@/server/ai/gemini-patient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Patients" };

const GENDER_SHORT = { MALE: "M", FEMALE: "F", OTHER: "O" } as const;

/**
 * The patient register: built to replace the Excel sheet or register book. One line to add a patient,
 * every patient in one easy list, and the next step (book, collect the bill) right on the row.
 */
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
  const canCreate = can(actor.role, "patient.create");
  const canBook = can(actor.role, "appointment.manage");
  const canBill = can(actor.role, "billing.view");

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

  const today = toDateKey();
  const nextOf = (a: string | null, b: string | null) => {
    const d = a && b ? (a < b ? a : b) : (a ?? b);
    return d ? formatDateKey(d) : null;
  };
  const view = rows.map((p) => {
    const age = computeAge(p);
    const due = p.invoices.reduce((sum, i) => sum + i.total - i.amountPaid, 0);
    return {
      id: p.id,
      name: p.fullName,
      code: p.patientCode,
      mobile: formatMobile(p.mobile),
      ageSex: `${age != null ? age : "—"} / ${GENDER_SHORT[p.gender]}`,
      lastVisit: p.appointments[0] ? formatDate(p.appointments[0].startsAt) : null,
      // Earliest upcoming follow-up: set by the doctor at a visit, or entered at the desk.
      followUp: nextOf(p.consultations[0]?.followUpDate ?? null, p.nextFollowUpDate && p.nextFollowUpDate >= today ? p.nextFollowUpDate : null),
      body: [p.heightCm ? `${Math.round(p.heightCm)} cm` : null, p.weightKg ? `${p.weightKg} kg` : null].filter(Boolean).join(" · ") || null,
      repeat: p.visitType === "REPEAT",
      due,
      dueInvoiceId: p.invoices[0]?.id ?? null,
    };
  });

  const actions = (r: (typeof view)[number]) => (
    <>
      {r.due > 0 && canBill && r.dueInvoiceId ? (
        <Button asChild size="sm">
          <Link href={`/clinic/billing/${r.dueInvoiceId}`}>Collect {formatPaise(r.due)}</Link>
        </Button>
      ) : null}
      {canBook ? (
        <Button asChild size="sm" variant="outline">
          <Link href={`/clinic/appointments?new=1&patientId=${r.id}`}>
            <CalendarPlus /> Book
          </Link>
        </Button>
      ) : null}
    </>
  );

  return (
    <>
      <PageHeader title="Patient register" description="All your patients in one simple list. Add a patient in one line." />

      {canCreate ? (
        <Card className="mb-4 py-4">
          <CardContent className="px-4">
            <QuickAddPatient canCheckIn={can(actor.role, "queue.manage")} canBook={canBook} aiVoice={featureOn(actor, "aiVoice") && geminiConfigured()} />
            <p className="mt-2 text-xs text-muted-foreground">
              Type one line, or tap “Speak to register” and say everything at once. Patient ID is automatic and WhatsApp updates are on.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <div className="mb-4">
        <PatientsToolbar canCreate={canCreate} />
      </div>

      <Card className="gap-0 py-0">
        {rows.length ? (
          <>
            {/* Laptop: a register-style table */}
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Patient ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead>Age / Sex</TableHead>
                  <TableHead>Ht / Wt</TableHead>
                  <TableHead>Last visit</TableHead>
                  <TableHead>Next follow-up</TableHead>
                  <TableHead className="text-right">Bill due</TableHead>
                  <TableHead className="pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-4 font-mono text-xs text-muted-foreground">{r.code}</TableCell>
                    <TableCell>
                      <Link href={`/clinic/patients/${r.id}`} className="font-medium hover:text-primary hover:underline">
                        {r.name}
                      </Link>
                      {r.repeat ? <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Repeat</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{r.mobile}</TableCell>
                    <TableCell className="tabular-nums">{r.ageSex}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{r.body ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{r.lastVisit ?? "—"}</TableCell>
                    <TableCell className={r.followUp ? "font-medium text-primary" : "text-muted-foreground"}>{r.followUp ?? "—"}</TableCell>
                    <TableCell className={r.due > 0 ? "text-right font-semibold tabular-nums text-amber-700" : "text-right text-muted-foreground"}>
                      {r.due > 0 ? formatPaise(r.due) : "—"}
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-2">{actions(r)}</div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {/* Phone: one card per patient */}
            <ul className="divide-y md:hidden">
              {view.map((r) => (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/clinic/patients/${r.id}`} className="block truncate font-medium hover:text-primary hover:underline">
                        {r.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        <span className="font-mono">{r.code}</span> · {r.ageSex} · <span className="tabular-nums">{r.mobile}</span>
                        {r.body ? ` · ${r.body}` : ""}
                        {r.repeat ? " · Repeat" : ""}
                      </span>
                    </div>
                    {r.due > 0 ? <span className="shrink-0 text-sm font-semibold tabular-nums text-amber-700">{formatPaise(r.due)} due</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Last visit: {r.lastVisit ?? "none yet"}
                    {r.followUp ? (
                      <>
                        {" · "}
                        <span className="font-medium text-primary">Follow-up {r.followUp}</span>
                      </>
                    ) : null}
                  </p>
                  <div className="mt-2 flex gap-2 [&>*]:flex-1">{actions(r)}</div>
                </li>
              ))}
            </ul>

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
            description={filters.q ? `Nothing found for "${filters.q}". Try a mobile number or patient ID.` : "Add your first patient in the line above."}
          />
        )}
      </Card>
    </>
  );
}
