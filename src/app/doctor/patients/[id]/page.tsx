import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, ClipboardList, ShieldAlert } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatMobile, titleCase } from "@/lib/format";
import { computeAge, formatDate, formatDateTime } from "@/lib/time";
import { getPatientMedicalRecord } from "@/server/services/consultations";
import { EmptyState } from "@/components/shared/empty-state";
import { Pill } from "@/components/shared/status-badge";
import { MedicalHistoryCard } from "@/components/doctor/medical-history-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Medical record" };

const RX_TONE = { DRAFT: "amber", ISSUED: "green", SUPERSEDED: "slate" } as const;

export default async function DoctorPatientRecordPage({ params }: PageProps<"/doctor/patients/[id]">) {
  const actor = await requirePageAccess("doctorPanel.access");
  const { id } = await params;
  let data;
  try {
    data = await getPatientMedicalRecord(actor, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    if (err instanceof AppError && err.code === "FORBIDDEN") {
      return <EmptyState icon={ShieldAlert} title="No access to this record" description={err.message} />;
    }
    throw err;
  }
  const { patient: p, upcoming } = data;
  const age = computeAge(p);

  return (
    <>
      <Link href="/doctor/patients" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Patients
      </Link>
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{p.fullName}</h1>
          <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs">{p.patientCode}</span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {age != null ? `${age} years` : "Age not recorded"} · {titleCase(p.gender)} · {formatMobile(p.mobile)}
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="gap-0 py-0 xl:col-span-2">
          <CardHeader className="border-b py-4">
            <CardTitle>Consultation history</CardTitle>
            <CardDescription>All consultations in this clinic, newest first. Access is logged.</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            {p.consultations.length ? (
              <ol className="divide-y">
                {p.consultations.map((c) => (
                  <li key={c.id} className="space-y-2 px-4 py-4 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{formatDate(c.startedAt)}</span>
                      <span className="text-muted-foreground">· {c.doctor.user.name}</span>
                      <Pill tone={c.status === "COMPLETED" ? "green" : "amber"}>{c.status === "COMPLETED" ? "Completed" : "In progress"}</Pill>
                      {c.doctorId === actor.doctorProfileId ? (
                        <Link href={`/doctor/consultations/${c.appointmentId}`} className="ml-auto text-xs font-medium text-primary hover:underline">
                          Open
                        </Link>
                      ) : null}
                    </div>
                    {c.diagnosis ? (
                      <p>
                        <span className="text-xs text-muted-foreground">Diagnosis: </span>
                        {c.diagnosis}
                      </p>
                    ) : null}
                    {c.chiefComplaint || c.symptoms ? (
                      <p className="text-muted-foreground">{[c.chiefComplaint, c.symptoms].filter(Boolean).join(" — ")}</p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      {[
                        c.bloodPressure ? `BP ${c.bloodPressure}` : null,
                        c.pulse != null ? `Pulse ${c.pulse}/min` : null,
                        c.temperatureC != null ? `${c.temperatureC}°C` : null,
                        c.weightKg != null ? `${c.weightKg} kg` : null,
                        c.followUpDate ? `Follow-up ${formatDate(new Date(`${c.followUpDate}T00:00:00Z`))}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {c.clinicalNotes ? <p className="rounded-md bg-muted/50 p-2 text-xs whitespace-pre-line">{c.clinicalNotes}</p> : null}
                    {c.prescriptions.map((rx) => (
                      <div key={rx.id} className="rounded-md border p-2">
                        <div className="mb-1 flex items-center gap-2 text-xs">
                          <span className="font-mono font-semibold">Rx v{rx.version}</span>
                          <Pill tone={RX_TONE[rx.status]}>{titleCase(rx.status)}</Pill>
                          {rx.issuedAt ? <span className="text-muted-foreground">{formatDateTime(rx.issuedAt)}</span> : null}
                          {rx.status !== "DRAFT" ? (
                            <a href={`/api/prescriptions/${rx.id}/pdf`} target="_blank" rel="noopener" className="ml-auto font-medium text-primary hover:underline">
                              PDF
                            </a>
                          ) : null}
                        </div>
                        <p className="text-xs">
                          {rx.items.map((i) => `${i.medicineName} ${i.dosage}, ${i.frequency} × ${i.durationDays}d`).join("; ")}
                        </p>
                      </div>
                    ))}
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState icon={ClipboardList} title="No consultations yet" />
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Medical history</CardTitle>
            </CardHeader>
            <CardContent>
              <MedicalHistoryCard patientId={p.id} history={p.medicalHistory} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Upcoming</CardTitle>
            </CardHeader>
            <CardContent>
              {upcoming.length ? (
                <ul className="space-y-2 text-sm">
                  {upcoming.map((u) => (
                    <li key={u.id} className="flex items-center gap-2">
                      <CalendarClock className="size-4 text-muted-foreground" />
                      {formatDateTime(u.startsAt)} · {u.doctor.user.name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No upcoming appointments.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
