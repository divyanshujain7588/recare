import type { Role } from "@prisma/client";

/**
 * Single source of truth for role-based access control.
 * Checked on the server in every page, server action and service.
 * The UI uses the same table only to hide controls, never to enforce access.
 */
export const PERMISSIONS = {
  "clinicPanel.access": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "doctorPanel.access": ["DOCTOR"],

  "patient.view": ["CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"],
  "patient.create": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "patient.update": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "medical.view": ["DOCTOR"],
  "medical.write": ["DOCTOR"],

  "appointment.view": ["CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"],
  "appointment.manage": ["CLINIC_ADMIN", "RECEPTIONIST"],

  "queue.view": ["CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"],
  "queue.manage": ["CLINIC_ADMIN", "RECEPTIONIST"],
  // Doctors run their own queue: call next, start and complete consultations.
  "queue.doctor": ["DOCTOR"],

  "availability.manage": ["CLINIC_ADMIN", "DOCTOR"], // doctors: own schedule only

  "billing.view": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "billing.manage": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "payment.reverse": ["CLINIC_ADMIN"],
  "revenue.clinic.view": ["CLINIC_ADMIN"],
  "revenue.own.view": ["DOCTOR"],
  "followUp.view": ["CLINIC_ADMIN", "RECEPTIONIST"],

  "inbox.view": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "inbox.reply": ["CLINIC_ADMIN", "RECEPTIONIST"],
  // Doctors only see conversations escalated to them (checked per conversation).
  "clinicalInbox.view": ["DOCTOR"],
  "reports.view": ["CLINIC_ADMIN"],
  "notifications.manage": ["CLINIC_ADMIN"],

  "settings.view": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "settings.manage": ["CLINIC_ADMIN"],
  "staff.view": ["CLINIC_ADMIN", "RECEPTIONIST"],
  "staff.manage": ["CLINIC_ADMIN"],
  "auditLog.view": ["CLINIC_ADMIN"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const ROLE_LABELS: Record<Role, string> = {
  CLINIC_ADMIN: "Clinic Admin",
  RECEPTIONIST: "Receptionist",
  DOCTOR: "Doctor",
};

/** Human readable rows for the "Roles and permissions" settings tab. */
export const PERMISSION_LABELS: { permission: Permission; label: string }[] = [
  { permission: "patient.create", label: "Register patients" },
  { permission: "patient.update", label: "Edit patient basic details" },
  { permission: "medical.view", label: "View diagnosis, notes and prescriptions" },
  { permission: "medical.write", label: "Record consultations and issue prescriptions" },
  { permission: "appointment.manage", label: "Book, reschedule and cancel appointments" },
  { permission: "queue.manage", label: "Check in patients and manage the queue" },
  { permission: "queue.doctor", label: "Call next patient and run consultations" },
  { permission: "availability.manage", label: "Set doctor availability and leave" },
  { permission: "billing.manage", label: "Create invoices and record payments" },
  { permission: "payment.reverse", label: "Reverse a recorded payment" },
  { permission: "revenue.own.view", label: "View own consultation revenue" },
  { permission: "revenue.clinic.view", label: "View whole-clinic revenue" },
  { permission: "inbox.reply", label: "Reply to patient WhatsApp chats" },
  { permission: "clinicalInbox.view", label: "Answer clinical questions escalated to them" },
  { permission: "reports.view", label: "View reports and audit activity" },
  { permission: "notifications.manage", label: "Notification settings and reminders" },
  { permission: "settings.manage", label: "Edit clinic profile" },
  { permission: "staff.manage", label: "Add or deactivate staff" },
  { permission: "auditLog.view", label: "View audit log" },
];

/** Where each role lands after login. */
export function homePathFor(role: Role): string {
  return role === "DOCTOR" ? "/doctor/dashboard" : "/clinic/dashboard";
}
