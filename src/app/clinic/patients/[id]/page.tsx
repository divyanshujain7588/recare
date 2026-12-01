import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarPlus, History, Lock, Receipt } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";
import { getPatientForStaff } from "@/server/services/patients";
import { computeAge, formatDate, formatDateTime, formatTime, toDateKey } from "@/lib/time";
import { formatMobile, formatPaise, titleCase } from "@/lib/format";
import { EditPatientButton } from "@/components/patients/edit-patient-button";
import { EmptyState } from "@/components/shared/empty-state";
import { AppointmentStatusBadge, AppointmentTypeLabel, InvoiceStatusBadge, Pill } from "@/components/shared/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Patient" };

async function load(actor: Parameters<typeof getPatientForStaff>[0], id: string) {
  try {
    return await getPatientForStaff(actor, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

export default async function PatientDetailPage({ params }: PageProps<"/clinic/patients/[id]">) {
  const actor = await requirePageAccess("clinicPanel.access");
  const { id } = await params;
  const p = await load(actor, id);
  const age = computeAge(p);
  const now = new Date();
  const upcoming = p.appointments.filter((a) => a.startsAt >= now && a.status === "BOOKED");
  const completed = p.appointments.filter((a) => a.status === "COMPLETED").length;

  return (
    <>
      <Link href="/clinic/patients" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All patients
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{p.fullName}</h1>
            <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs">{p.patientCode}</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {age != null ? `${age} years` : "Age not recorded"} · {titleCase(p.gender)} · Registered {formatDate(p.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(actor.role, "patient.update") ? (
            <EditPatientButton
              patientId={p.id}
              initial={{
                fullName: p.fullName,
                gender: p.gender,
                ageMode: p.dateOfBirth ? "dob" : "age",
                dateOfBirth: p.dateOfBirth ? p.dateOfBirth.toISOString().slice(0, 10) : "",
                ageYears: age != null && !p.dateOfBirth ? String(age) : "",
                mobile: p.mobile,
                email: p.email ?? "",
                address: p.address ?? "",
                whatsappConsent: p.whatsappConsent,
                heightCm: p.heightCm != null ? String(p.heightCm) : "",
                weightKg: p.weightKg != null ? String(p.weightKg) : "",
                visitType: p.visitType,
                nextFollowUpDate: p.nextFollowUpDate ?? "",
              }}
            />
          ) : null}
          {can(actor.role, "appointment.manage") ? (
            <Button asChild>
              <Link href={`/clinic/appointments?new=1&patientId=${p.id}`}>
                <CalendarPlus /> Book appointment
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Basic details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4">
                <Detail label="Mobile">{formatMobile(p.mobile)}</Detail>
                <Detail label="Email">{p.email ?? "—"}</Detail>
                <Detail label="Date of birth">{p.dateOfBirth ? formatDate(p.dateOfBirth) : "—"}</Detail>
                <Detail label="Gender">{titleCase(p.gender)}</Detail>
                <div className="col-span-2">
                  <Detail label="Address">{p.address ?? "—"}</Detail>
                </div>
                <div className="col-span-2">
                  <Detail label="WhatsApp">
                    {p.whatsappConsent ? (
                      <Pill tone="green">Opted in{p.whatsappConsentAt ? ` on ${formatDate(p.whatsappConsentAt)}` : ""}</Pill>
                    ) : p.whatsappOptOutAt ? (
                      <Pill tone="red">Replied STOP on {formatDate(p.whatsappOptOutAt)}: no messages until START</Pill>
                    ) : (
                      <Pill tone="slate">No consent: messages will not be sent</Pill>
                    )}
                  </Detail>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-3 gap-4 text-center">
                <Detail label="Visits">{p.appointments.length}</Detail>
                <Detail label="Completed">{completed}</Detail>
                <Detail label="Upcoming">{upcoming.length}</Detail>
              </dl>
            </CardContent>
          </Card>

          <div className="flex items-start gap-3 rounded-lg border border-dashed bg-card p-4 text-sm text-muted-foreground">
            <Lock className="mt-0.5 size-4 shrink-0" />
            <p>Diagnosis, clinical notes and prescriptions are private to the doctor and the patient. They are not shown in the Clinic Panel.</p>
          </div>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Appointment history</CardTitle>
              <CardDescription>Most recent first</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {p.appointments.length ? (
                <div className="max-h-[480px] overflow-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="pl-4">Date</TableHead>
                        <TableHead>Doctor</TableHead>
                        <TableHead className="hidden sm:table-cell">Type</TableHead>
                        <TableHead className="hidden md:table-cell">Reason</TableHead>
                        <TableHead className="pr-4">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {p.appointments.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="pl-4 whitespace-nowrap">
                            <span className="block">{formatDate(a.startsAt)}</span>
                            <span className="text-xs text-muted-foreground">
                              {formatTime(a.startsAt)}
                              {toDateKey(a.startsAt) === toDateKey() ? " · Today" : ""}
                            </span>
                          </TableCell>
                          <TableCell>
                            <span className="block">{a.doctor.user.name}</span>
                            <span className="text-xs text-muted-foreground">{a.doctor.specialization}</span>
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">
                            <AppointmentTypeLabel type={a.type} mode={a.onlineMode} />
                          </TableCell>
                          <TableCell className="hidden max-w-48 truncate text-muted-foreground md:table-cell">{a.reason ?? "—"}</TableCell>
                          <TableCell className="pr-4">
                            <AppointmentStatusBadge status={a.status} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <EmptyState icon={History} title="No appointments yet" description="Book the first appointment for this patient." />
              )}
            </CardContent>
          </Card>

          {can(actor.role, "billing.view") ? (
            <Card className="gap-0 py-0">
              <CardHeader className="border-b py-4">
                <CardTitle>Recent bills</CardTitle>
                <CardDescription>Billing screens arrive in Phase 2</CardDescription>
              </CardHeader>
              <CardContent className="px-0">
                {p.invoices.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="pl-4">Invoice</TableHead>
                        <TableHead className="hidden sm:table-cell">Issued</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead className="pr-4">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {p.invoices.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="pl-4 font-mono text-xs">{inv.invoiceNumber}</TableCell>
                          <TableCell className="hidden sm:table-cell">{formatDateTime(inv.issuedAt)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatPaise(inv.total)}</TableCell>
                          <TableCell className="pr-4">
                            <InvoiceStatusBadge status={inv.status} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState icon={Receipt} title="No bills yet" />
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
