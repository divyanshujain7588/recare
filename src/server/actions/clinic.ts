"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/auth/session";
import { id } from "@/lib/validation/schemas";
import * as appointments from "@/server/services/appointments";
import * as billing from "@/server/services/billing";
import * as patients from "@/server/services/patients";
import * as queue from "@/server/services/queue";
import * as settings from "@/server/services/settings";
import { toResult } from "./result";

// Every action: 1) authenticates and checks the permission, 2) validates input with zod
// inside the service, 3) runs the service scoped to the actor's clinic, 4) revalidates views.

const refreshClinic = () => revalidatePath("/clinic", "layout");

// ─── Patients ───────────────────────────────────────────────────────────

export async function createPatientAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("patient.create");
    const patient = await patients.createPatient(actor, input);
    refreshClinic();
    return patient;
  }, "Patient registered");
}

export async function updatePatientAction(patientId: unknown, input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("patient.update");
    const patient = await patients.updatePatient(actor, id.parse(patientId), input);
    refreshClinic();
    return patient;
  }, "Patient details updated");
}

export async function searchPatientsAction(q: unknown) {
  return toResult(async () => {
    const actor = await requireActor("patient.view");
    return patients.searchPatients(actor, typeof q === "string" ? q.slice(0, 100) : "");
  });
}

// ─── Appointments ───────────────────────────────────────────────────────

export async function getSlotsAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("appointment.view");
    return appointments.getAvailableSlots(actor, input);
  });
}

export async function createAppointmentAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("appointment.manage");
    const appt = await appointments.createAppointment(actor, input);
    refreshClinic();
    return { id: appt.id };
  }, "Appointment booked");
}

export async function rescheduleAppointmentAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("appointment.manage");
    const appt = await appointments.rescheduleAppointment(actor, input);
    refreshClinic();
    return { id: appt.id };
  }, "Appointment rescheduled");
}

export async function cancelAppointmentAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("appointment.manage");
    const res = await appointments.cancelAppointment(actor, input);
    refreshClinic();
    return res;
  }, "Appointment cancelled");
}

// ─── Queue ──────────────────────────────────────────────────────────────

export async function checkInAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("queue.manage");
    const entry = await queue.checkIn(actor, input);
    refreshClinic();
    return entry;
  });
}

export async function walkInAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("queue.manage");
    const entry = await queue.checkInWalkIn(actor, input);
    refreshClinic();
    return entry;
  });
}

export async function updateQueueEntryAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("queue.manage");
    const res = await queue.updateQueueEntry(actor, input);
    refreshClinic();
    return res;
  }, "Queue updated");
}

export async function callNextAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("queue.manage");
    const res = await queue.callNext(actor, input);
    refreshClinic();
    return res;
  });
}

// ─── Settings (Clinic Admin only) ───────────────────────────────────────

export async function updateClinicProfileAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("settings.manage");
    const clinic = await settings.updateClinicProfile(actor, input);
    refreshClinic();
    return clinic;
  }, "Clinic profile saved");
}

export async function createStaffAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("staff.manage");
    const user = await settings.createStaff(actor, input);
    refreshClinic();
    return user;
  }, "Staff member added");
}

export async function setStaffActiveAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("staff.manage");
    const res = await settings.setStaffActive(actor, input);
    refreshClinic();
    return res;
  }, "Staff status updated");
}

// ─── Phase 2: appointments ──────────────────────────────────────────────

export async function markNoShowAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("appointment.manage");
    const res = await appointments.markNoShow(actor, input);
    refreshClinic();
    return res;
  }, "Marked as no-show");
}

export async function setMeetingLinkAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("appointment.manage");
    const res = await appointments.setMeetingLink(actor, input);
    refreshClinic();
    return res;
  }, "Meeting link saved");
}

// ─── Phase 2: billing ───────────────────────────────────────────────────

export async function getInvoiceDefaultsAction(appointmentId: unknown) {
  return toResult(async () => {
    const actor = await requireActor("billing.manage");
    return billing.getInvoiceDefaults(actor, id.parse(appointmentId));
  });
}

export async function createInvoiceAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("billing.manage");
    const invoice = await billing.createInvoice(actor, input);
    refreshClinic();
    revalidatePath("/doctor", "layout");
    return invoice;
  }, "Invoice created");
}

export async function recordPaymentAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("billing.manage");
    const res = await billing.recordPayment(actor, input);
    refreshClinic();
    revalidatePath("/doctor", "layout");
    return res;
  }, "Payment recorded");
}

export async function reversePaymentAction(input: unknown) {
  return toResult(async () => {
    const actor = await requireActor("payment.reverse");
    const res = await billing.reversePayment(actor, input);
    refreshClinic();
    revalidatePath("/doctor", "layout");
    return res;
  }, "Payment reversed");
}
