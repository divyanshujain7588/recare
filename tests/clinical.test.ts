import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  completeConsultation,
  getConsultationWorkspace,
  getPatientMedicalRecord,
  saveConsultationDraft,
  saveMedicalHistory,
} from "@/server/services/consultations";
import {
  discardPrescriptionDraft,
  getPrescriptionForPdf,
  issuePrescription,
  revisePrescription,
  savePrescriptionDraft,
} from "@/server/services/prescriptions";
import { getPatientForStaff } from "@/server/services/patients";
import { listFollowUps } from "@/server/services/followups";
import { renderPrescriptionPdf } from "@/server/pdf/documents";
import { completedVisit, expectAppError, makeClinic, makePatient, resetDb, startVisit } from "./helpers";

const rxInput = (appointmentId: string, medicine = "Paracetamol 650") => ({
  appointmentId,
  items: [{ medicineName: medicine, dosage: "650 mg", frequency: "1-0-1", durationDays: 3, timing: "After food" }],
  advice: "Rest",
});

describe("unauthorized access to medical information", () => {
  let a: Awaited<ReturnType<typeof makeClinic>>;
  let b: Awaited<ReturnType<typeof makeClinic>>;
  let patientId: string;
  let appointmentId: string;

  beforeEach(async () => {
    await resetDb();
    a = await makeClinic("A");
    b = await makeClinic("B");
    patientId = (await makePatient(a.clinic.id)).id;
    appointmentId = await startVisit(a, patientId);
    await saveConsultationDraft(a.asDoctor, { appointmentId, diagnosis: "SECRET-DX", clinicalNotes: "SECRET-NOTES" });
    await saveMedicalHistory(a.asDoctor, { patientId, allergies: "SECRET-ALLERGY" });
  });

  it("blocks reception and admin from the consultation workspace and medical record", async () => {
    for (const actor of [a.asReceptionist, a.asAdmin]) {
      await expectAppError(getConsultationWorkspace(actor, appointmentId), "FORBIDDEN");
      await expectAppError(getPatientMedicalRecord(actor, patientId), "FORBIDDEN");
      await expectAppError(saveMedicalHistory(actor, { patientId, allergies: "x" }), "FORBIDDEN");
      await expectAppError(saveConsultationDraft(actor, { appointmentId, diagnosis: "x" }), "FORBIDDEN");
    }
  });

  it("never returns medical history or consultation content to staff", async () => {
    const profile = await getPatientForStaff(a.asReceptionist, patientId);
    expect(JSON.stringify(profile)).not.toContain("SECRET");
  });

  it("blocks a doctor with no appointment with the patient", async () => {
    const other = await db.user.create({
      data: { clinicId: a.clinic.id, role: "DOCTOR", name: "Dr. Other", email: `other-${Date.now()}@test.local`, passwordHash: "x" },
    });
    const otherProfile = await db.doctorProfile.create({ data: { userId: other.id, clinicId: a.clinic.id, specialization: "ENT" } });
    const asOther = { userId: other.id, clinicId: a.clinic.id, role: "DOCTOR" as const, doctorProfileId: otherProfile.id };
    await expectAppError(getPatientMedicalRecord(asOther, patientId), "FORBIDDEN");
    await expectAppError(getConsultationWorkspace(asOther, appointmentId), "FORBIDDEN");
    await expectAppError(savePrescriptionDraft(asOther, rxInput(appointmentId)), "FORBIDDEN");
  });

  it("hides records from a doctor in another clinic", async () => {
    await expectAppError(getPatientMedicalRecord(b.asDoctor, patientId), "NOT_FOUND");
    await expectAppError(getConsultationWorkspace(b.asDoctor, appointmentId), "NOT_FOUND");
  });

  it("lets the treating doctor read the record and logs the access", async () => {
    const ws = await getConsultationWorkspace(a.asDoctor, appointmentId);
    expect(ws.appointment.consultation?.diagnosis).toBe("SECRET-DX");
    expect(ws.history?.allergies).toBe("SECRET-ALLERGY");
    expect(await db.auditLog.count({ where: { action: "consultation.view", entityId: appointmentId } })).toBe(1);
  });

  it("does not let reception or admin download a prescription PDF", async () => {
    const draft = await savePrescriptionDraft(a.asDoctor, rxInput(appointmentId));
    await issuePrescription(a.asDoctor, { prescriptionId: draft.id });
    await expectAppError(getPrescriptionForPdf(a.asReceptionist, draft.id), "FORBIDDEN");
    await expectAppError(getPrescriptionForPdf(a.asAdmin, draft.id), "FORBIDDEN");
    await expectAppError(getPrescriptionForPdf(b.asDoctor, draft.id), "NOT_FOUND"); // other clinic
    const rx = await getPrescriptionForPdf(a.asDoctor, draft.id);
    const pdf = await renderPrescriptionPdf(rx);
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
  });

  it("shows reception only the follow-up date, never the diagnosis", async () => {
    await completeConsultation(a.asDoctor, { appointmentId, diagnosis: "SECRET-DX", followUpDate: "2099-01-01" });
    // Follow-ups list is windowed to the next 30 days; widen it for this far-future date.
    const rows = await listFollowUps(a.asReceptionist, { windowDays: 365 * 100 });
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("SECRET");
    await expectAppError(listFollowUps(a.asDoctor), "FORBIDDEN");
  });
});

describe("consultation lifecycle", () => {
  beforeEach(resetDb);

  it("requires a diagnosis to complete and then locks the record", async () => {
    const a = await makeClinic("A");
    const p = await makePatient(a.clinic.id);
    const appointmentId = await startVisit(a, p.id);
    await expectAppError(completeConsultation(a.asDoctor, { appointmentId }), "VALIDATION");
    await completeConsultation(a.asDoctor, { appointmentId, diagnosis: "Gastritis", bloodPressure: "120/80", pulse: 72 });
    const appt = await db.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: { queueEntry: true, consultation: true } });
    expect(appt.status).toBe("COMPLETED");
    expect(appt.queueEntry?.status).toBe("COMPLETED");
    expect(appt.consultation?.status).toBe("COMPLETED");
    await expectAppError(saveConsultationDraft(a.asDoctor, { appointmentId, diagnosis: "changed" }), "CONFLICT");
  });

  it("rejects invalid vitals", async () => {
    const a = await makeClinic("A");
    const p = await makePatient(a.clinic.id);
    const appointmentId = await startVisit(a, p.id);
    await expect(saveConsultationDraft(a.asDoctor, { appointmentId, bloodPressure: "high" })).rejects.toThrow();
    await expect(saveConsultationDraft(a.asDoctor, { appointmentId, temperatureC: 60 })).rejects.toThrow();
  });
});

describe("prescription immutability", () => {
  let a: Awaited<ReturnType<typeof makeClinic>>;
  let appointmentId: string;

  beforeEach(async () => {
    await resetDb();
    a = await makeClinic("A");
    const p = await makePatient(a.clinic.id);
    appointmentId = await completedVisit(a, p.id);
  });

  it("never changes an issued prescription; corrections become a new version", async () => {
    const v1 = await savePrescriptionDraft(a.asDoctor, rxInput(appointmentId, "Paracetamol 650"));
    await issuePrescription(a.asDoctor, { prescriptionId: v1.id });

    // Saving again creates a NEW draft (v2); v1 keeps its items.
    const v2 = await savePrescriptionDraft(a.asDoctor, rxInput(appointmentId, "Cetirizine 10"));
    expect(v2.id).not.toBe(v1.id);
    const v1Row = await db.prescription.findUniqueOrThrow({ where: { id: v1.id }, include: { items: true } });
    expect(v1Row.status).toBe("ISSUED");
    expect(v1Row.items.map((i) => i.medicineName)).toEqual(["Paracetamol 650"]);

    await issuePrescription(a.asDoctor, { prescriptionId: v2.id });
    const after = await db.prescription.findMany({ where: { consultationId: v1Row.consultationId }, orderBy: { version: "asc" } });
    expect(after.map((r) => [r.version, r.status])).toEqual([
      [1, "SUPERSEDED"],
      [2, "ISSUED"],
    ]);
    expect(after[1]!.supersedesId).toBe(v1.id);
  });

  it("refuses to re-issue, discard or revise the wrong versions", async () => {
    const v1 = await savePrescriptionDraft(a.asDoctor, rxInput(appointmentId));
    await issuePrescription(a.asDoctor, { prescriptionId: v1.id });
    await expectAppError(issuePrescription(a.asDoctor, { prescriptionId: v1.id }), "CONFLICT");
    await expectAppError(discardPrescriptionDraft(a.asDoctor, { prescriptionId: v1.id }), "CONFLICT");
    const draft = await revisePrescription(a.asDoctor, { prescriptionId: v1.id });
    const copy = await db.prescription.findUniqueOrThrow({ where: { id: draft.id }, include: { items: true } });
    expect(copy.status).toBe("DRAFT");
    expect(copy.version).toBe(2);
    expect(copy.items).toHaveLength(1);
    await issuePrescription(a.asDoctor, { prescriptionId: draft.id });
    await expectAppError(revisePrescription(a.asDoctor, { prescriptionId: v1.id }), "CONFLICT"); // v1 is superseded now
  });

  it("does not allow a draft PDF", async () => {
    const draft = await savePrescriptionDraft(a.asDoctor, rxInput(appointmentId));
    await expectAppError(getPrescriptionForPdf(a.asDoctor, draft.id), "CONFLICT");
  });
});
