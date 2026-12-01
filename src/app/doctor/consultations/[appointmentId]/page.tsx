import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, History, ShieldAlert } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatMobile, titleCase } from "@/lib/format";
import { computeAge, formatDate, formatTime, toDateKey } from "@/lib/time";
import { getConsultationWorkspace } from "@/server/services/consultations";
import { EmptyState } from "@/components/shared/empty-state";
import { VisitLifecycle } from "@/components/shared/visit-lifecycle";
import { AppointmentTypeLabel } from "@/components/shared/status-badge";
import { ConsultationForm } from "@/components/doctor/consultation-form";
import { PrescriptionBuilder } from "@/components/doctor/prescription-builder";
import { MedicalHistoryCard } from "@/components/doctor/medical-history-card";
import { OnlineJoinCard } from "@/components/doctor/online-join-card";
import { ConsultationLink } from "@/components/doctor/doctor-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Consultation" };

const str = (v: number | null | undefined) => (v == null ? "" : String(v));

export default async function ConsultationPage({ params }: PageProps<"/doctor/consultations/[appointmentId]">) {
  const actor = await requirePageAccess("doctorPanel.access");
  const { appointmentId } = await params;
  let data;
  try {
    data = await getConsultationWorkspace(actor, appointmentId);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    if (err instanceof AppError && err.code === "FORBIDDEN") {
      return <EmptyState icon={ShieldAlert} title="Not your appointment" description={err.message} />;
    }
    throw err;
  }
  const { appointment: a, history, previousVisits, clinic } = data;
  const p = a.patient;
  const c = a.consultation;
  const age = computeAge(p);
  const ageGender = `${age != null ? `${age} yrs` : "Age n/a"} · ${titleCase(p.gender)}`;
  // Measured at the front desk when registering (or by voice).
  const deskBody = [p.heightCm ? `Ht ${Math.round(p.heightCm)} cm` : null, p.weightKg ? `Wt ${p.weightKg} kg` : null].filter(Boolean).join(" · ");
  const completed = c?.status === "COMPLETED";
  const prescriptions = c?.prescriptions ?? [];

  return (
    <>
      <Link href="/doctor/queue" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Live queue
      </Link>

      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {a.queueEntry ? (
              <span className="rounded-md bg-primary px-2 py-0.5 font-mono text-sm font-semibold text-primary-foreground">
                Token {String(a.queueEntry.tokenNumber).padStart(2, "0")}
              </span>
            ) : null}
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{p.fullName}</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {p.patientCode} · {ageGender} · {formatMobile(p.mobile)} · {formatDate(a.startsAt)}, {formatTime(a.startsAt)}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <AppointmentTypeLabel type={a.type} mode={a.onlineMode} />
            <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
              {p.visitType === "REPEAT" ? "Repeat visit" : "First visit"}
            </span>
            {deskBody ? <span className="text-xs text-muted-foreground">{deskBody}</span> : null}
            {a.reason ? <span className="text-xs text-muted-foreground">Reason: {a.reason}</span> : null}
          </div>
        </div>
        <VisitLifecycle status={a.status} className="lg:justify-end" />
      </div>

      {a.type === "ONLINE" ? (
        <div className="mb-6">
          <OnlineJoinCard
            appointmentId={a.id}
            patientName={p.fullName}
            patientMobile={p.mobile}
            mode={a.onlineMode}
            meetingLink={a.meetingLink}
            closed={completed || a.status === "CANCELLED"}
          />
        </div>
      ) : null}

      {!c ? (
        <Card className="mb-6">
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {a.status === "BOOKED" && a.type === "IN_PERSON"
                ? "The patient has not been checked in by reception yet."
                : "This consultation has not started yet."}
            </p>
            <ConsultationLink appointment={{ id: a.id, status: a.status, type: a.type }} isToday={toDateKey(a.startsAt) === toDateKey()} />
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          {c ? (
            <Card>
              <CardHeader>
                <CardTitle>Consultation</CardTitle>
                <CardDescription>
                  {completed ? "Completed" : "Draft"} · started {formatTime(c.startedAt)}. Recorded by the doctor; the app does not suggest diagnoses or treatment.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ConsultationForm
                  appointmentId={a.id}
                  readOnly={completed}
                  hasIssuedPrescription={prescriptions.some((x) => x.status === "ISSUED")}
                  initial={{
                    chiefComplaint: c.chiefComplaint ?? a.reason ?? "",
                    symptoms: c.symptoms ?? "",
                    bloodPressure: c.bloodPressure ?? "",
                    temperatureC: str(c.temperatureC),
                    pulse: str(c.pulse),
                    weightKg: str(c.weightKg ?? (c.status !== "COMPLETED" ? p.weightKg : null)),
                    diagnosis: c.diagnosis ?? "",
                    clinicalNotes: c.clinicalNotes ?? "",
                    followUpDate: c.followUpDate ?? "",
                  }}
                />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Prescription</CardTitle>
              <CardDescription>Issued prescriptions are never edited. Corrections are issued as a new version.</CardDescription>
            </CardHeader>
            <CardContent>
              <PrescriptionBuilder
                appointmentId={a.id}
                canWrite={!!c}
                prescriptions={prescriptions}
                defaultFollowUp={c?.followUpDate ?? null}
                header={{
                  clinic,
                  doctor: {
                    name: a.doctor.user.name,
                    specialization: a.doctor.specialization,
                    qualification: a.doctor.qualification,
                    registrationNumber: a.doctor.registrationNumber,
                  },
                  patient: { fullName: p.fullName, patientCode: p.patientCode, ageGender },
                  diagnosis: c?.diagnosis ?? null,
                }}
              />
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Medical history</CardTitle>
              <CardDescription>Visible to doctors only</CardDescription>
            </CardHeader>
            <CardContent>
              <MedicalHistoryCard patientId={p.id} history={history} />
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-4">
              <CardTitle>Previous visits</CardTitle>
              <CardDescription>
                <Link href={`/doctor/patients/${p.id}`} className="text-primary hover:underline">
                  Full medical record
                </Link>
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[520px] overflow-y-auto px-0">
              {previousVisits.length ? (
                <ul className="divide-y">
                  {previousVisits.map((v) => (
                    <li key={v.id} className="space-y-1 px-4 py-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{formatDate(v.startedAt)}</span>
                        <span className="text-xs text-muted-foreground">{v.doctor.user.name}</span>
                      </div>
                      {v.diagnosis ? <p>{v.diagnosis}</p> : null}
                      {v.chiefComplaint ? <p className="text-xs text-muted-foreground">Complaint: {v.chiefComplaint}</p> : null}
                      <p className="text-xs text-muted-foreground">
                        {[
                          v.bloodPressure ? `BP ${v.bloodPressure}` : null,
                          v.pulse != null ? `Pulse ${v.pulse}` : null,
                          v.temperatureC != null ? `${v.temperatureC}°C` : null,
                          v.weightKg != null ? `${v.weightKg} kg` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {v.prescriptions[0] ? (
                        <p className="text-xs">
                          <span className="text-muted-foreground">Rx: </span>
                          {v.prescriptions[0].items.map((i) => `${i.medicineName} ${i.dosage} (${i.frequency})`).join(", ")}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={History} title="First visit" description="No earlier consultations in this clinic." />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
