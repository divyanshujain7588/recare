"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/auth/session";
import { setMeetingLink } from "@/server/services/appointments";
import * as availability from "@/server/services/availability";
import * as consultations from "@/server/services/consultations";
import * as prescriptions from "@/server/services/prescriptions";
import { callNext } from "@/server/services/queue";
import { toResult } from "./result";

// Doctor Panel actions. Each authenticates, then calls a service that re-checks the role,
// the clinic and that the appointment/prescription belongs to this doctor.

const refreshAll = () => {
  revalidatePath("/doctor", "layout");
  revalidatePath("/clinic", "layout");
};

export async function doctorCallNextAction() {
  return toResult(async () => {
    const actor = await requireActor("queue.doctor");
    const res = await callNext(actor, { doctorId: actor.doctorProfileId });
    refreshAll();
    return res;
  });
}

export async function startConsultationAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("queue.doctor");
    const res = await consultations.startConsultation(actor, input);
    refreshAll();
    return res;
  });
}

export async function saveConsultationDraftAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("medical.write");
    const res = await consultations.saveConsultationDraft(actor, input);
    revalidatePath("/doctor", "layout");
    return res;
  }, "Draft saved");
}

export async function completeConsultationAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("medical.write");
    const res = await consultations.completeConsultation(actor, input);
    refreshAll();
    return res;
  }, "Consultation completed");
}

export async function saveMedicalHistoryAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("medical.write");
    const res = await consultations.saveMedicalHistory(actor, input);
    revalidatePath("/doctor", "layout");
    return res;
  }, "Medical history saved");
}

export async function savePrescriptionDraftAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("medical.write");
    const res = await prescriptions.savePrescriptionDraft(actor, input);
    revalidatePath("/doctor", "layout");
    return res;
  }, "Prescription draft saved");
}

export async function issuePrescriptionAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("medical.write");
    const res = await prescriptions.issuePrescription(actor, input);
    revalidatePath("/doctor", "layout");
    return res;
  }, "Prescription issued");
}

export async function revisePrescriptionAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("medical.write");
    const res = await prescriptions.revisePrescription(actor, input);
    revalidatePath("/doctor", "layout");
    return res;
  }, "New version started");
}

export async function discardPrescriptionDraftAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("medical.write");
    const res = await prescriptions.discardPrescriptionDraft(actor, input);
    revalidatePath("/doctor", "layout");
    return res;
  }, "Draft discarded");
}

export async function updateAvailabilityAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("availability.manage");
    const res = await availability.updateAvailability(actor, input);
    refreshAll();
    return res;
  }, "Availability saved");
}

export async function addLeaveAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("availability.manage");
    const res = await availability.addLeave(actor, input);
    refreshAll();
    return res;
  }, "Leave added");
}

export async function removeLeaveAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("availability.manage");
    const res = await availability.removeLeave(actor, input);
    refreshAll();
    return res;
  }, "Leave removed");
}

export async function doctorSetMeetingLinkAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("queue.doctor");
    const res = await setMeetingLink(actor, input);
    refreshAll();
    return res;
  }, "Meeting link saved");
}
