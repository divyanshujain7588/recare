import type { AttachmentType, NotificationType } from "@prisma/client";

/**
 * WhatsApp message templates. Bodies are deterministic text; there is no AI and no medical advice.
 * Only templates marked `confidential` carry medical content (prescriptions, medicines); those messages are
 * hidden from reception and admin in the inbox and only reach the patient's own chat.
 */

export type Button = { id: string; title: string };
export type TemplateCategory = "appointments" | "reminders" | "prescriptions" | "billing" | "visit";

export type TemplateVars = Record<string, string>;

type Template = {
  key: string;
  type: NotificationType;
  category: TemplateCategory;
  label: string;
  title: string;
  confidential?: boolean;
  attachment?: AttachmentType;
  body: (v: TemplateVars) => string;
  buttons?: (v: TemplateVars) => Button[];
  sample: TemplateVars;
};

const menu: Button = { id: "menu", title: "Main menu" };

export const TEMPLATES = {
  "appointment.booked": {
    key: "appointment.booked",
    type: "APPOINTMENT_CONFIRMATION",
    category: "appointments",
    label: "Appointment booked",
    title: "Appointment confirmed",
    body: (v) =>
      `Hello ${v.patient}, your ${v.kind} appointment with ${v.doctor} at ${v.clinic} is confirmed for ${v.when}.${v.link ? `\nJoin link: ${v.link}` : ""}`,
    buttons: (v) => [
      { id: `rs:appt:${v.appointmentId}`, title: "Reschedule" },
      { id: `cx:appt:${v.appointmentId}`, title: "Cancel" },
      menu,
    ],
    sample: { patient: "Asha", kind: "clinic", doctor: "Dr. Arjun Deshpande", clinic: "Sanjeevani Family Clinic", when: "Mon, 30 Nov, 10:30 AM", appointmentId: "demo", link: "" },
  },
  "appointment.rescheduled": {
    key: "appointment.rescheduled",
    type: "APPOINTMENT_RESCHEDULED",
    category: "appointments",
    label: "Appointment rescheduled",
    title: "Appointment rescheduled",
    body: (v) => `Hello ${v.patient}, your appointment with ${v.doctor} has been moved to ${v.when}.`,
    buttons: (v) => [{ id: `cx:appt:${v.appointmentId}`, title: "Cancel" }, menu],
    sample: { patient: "Asha", doctor: "Dr. Arjun Deshpande", when: "Tue, 1 Dec, 11:00 AM", appointmentId: "demo" },
  },
  "appointment.cancelled": {
    key: "appointment.cancelled",
    type: "APPOINTMENT_CANCELLED",
    category: "appointments",
    label: "Appointment cancelled",
    title: "Appointment cancelled",
    body: (v) => `Hello ${v.patient}, your appointment with ${v.doctor} on ${v.when} has been cancelled. Reply MENU to book a new one.`,
    buttons: () => [{ id: "m:book", title: "Book again" }, menu],
    sample: { patient: "Asha", doctor: "Dr. Arjun Deshpande", when: "Mon, 30 Nov, 10:30 AM" },
  },
  "appointment.reminder": {
    key: "appointment.reminder",
    type: "APPOINTMENT_REMINDER",
    category: "reminders",
    label: "Upcoming appointment reminder",
    title: "Appointment reminder",
    body: (v) => `Reminder: you have an appointment with ${v.doctor} at ${v.clinic} on ${v.when}. Please confirm.`,
    buttons: (v) => [
      { id: `ap:confirm:${v.appointmentId}`, title: "Confirm" },
      { id: `rs:appt:${v.appointmentId}`, title: "Reschedule" },
      { id: `cx:appt:${v.appointmentId}`, title: "Cancel" },
    ],
    sample: { doctor: "Dr. Arjun Deshpande", clinic: "Sanjeevani Family Clinic", when: "tomorrow, 10:30 AM", appointmentId: "demo" },
  },
  "prescription.issued": {
    key: "prescription.issued",
    type: "PRESCRIPTION",
    category: "prescriptions",
    label: "Prescription issued",
    title: "Your prescription",
    confidential: true,
    attachment: "PRESCRIPTION",
    body: (v) => `${v.doctor} has issued your prescription${v.corrected ? " (corrected version)" : ""}. Tap the document to view it.`,
    buttons: () => [menu],
    sample: { doctor: "Dr. Arjun Deshpande", corrected: "" },
  },
  "invoice.generated": {
    key: "invoice.generated",
    type: "INVOICE",
    category: "billing",
    label: "Invoice generated",
    title: "Your bill",
    attachment: "INVOICE",
    body: (v) => `Your bill ${v.invoiceNumber} for ${v.total} is ready. Amount due: ${v.balance}.`,
    buttons: () => [{ id: "m:bills", title: "My bills" }, menu],
    sample: { invoiceNumber: "INV-SFC-000149", total: "₹1,000", balance: "₹1,000" },
  },
  "payment.recorded": {
    key: "payment.recorded",
    type: "PAYMENT_RECEIVED",
    category: "billing",
    label: "Payment recorded",
    title: "Payment received",
    body: (v) => `We received ${v.amount} by ${v.method} for bill ${v.invoiceNumber}. ${v.balanceLine} Thank you!`,
    sample: { amount: "₹1,000", method: "UPI", invoiceNumber: "INV-SFC-000149", balanceLine: "Your bill is fully paid." },
  },
  "consultation.completed": {
    key: "consultation.completed",
    type: "CONSULTATION_COMPLETED",
    category: "visit",
    label: "Thank you after the visit",
    title: "Thank you for visiting",
    body: (v) => `Thank you for visiting ${v.clinic} today, ${v.patient}. Get well soon!${v.followUp ? ` Your follow-up is due on ${v.followUp}.` : ""}`,
    buttons: (v) => [{ id: `fb:start:${v.appointmentId}`, title: "Rate your visit" }, menu],
    sample: { clinic: "Sanjeevani Family Clinic", patient: "Asha", followUp: "Mon, 7 Dec", appointmentId: "demo" },
  },
  "followup.due": {
    key: "followup.due",
    type: "FOLLOW_UP",
    category: "reminders",
    label: "Follow-up due",
    title: "Follow-up reminder",
    body: (v) => `Your follow-up visit with ${v.doctor} is due on ${v.date}. Would you like to book it?`,
    buttons: (v) => [{ id: `fu:book:${v.doctorId}:${v.appointmentId}`, title: "Book follow-up" }, menu],
    sample: { doctor: "Dr. Arjun Deshpande", date: "Mon, 7 Dec", doctorId: "demo", appointmentId: "demo" },
  },
  "followup.reminder": {
    key: "followup.reminder",
    type: "FOLLOW_UP",
    category: "reminders",
    label: "Follow-up due (date set at the desk)",
    title: "Follow-up reminder",
    body: (v) => `Reminder: your follow-up visit at ${v.clinic} is due on ${v.date}. Would you like to book it?`,
    // One doctor: book straight with them. Several: start the normal booking menu.
    buttons: (v) => [{ id: v.doctorId ? `fu:book:${v.doctorId}:` : "m:book", title: "Book follow-up" }, menu],
    sample: { clinic: "Sanjeevani Family Clinic", date: "Mon, 7 Dec", doctorId: "" },
  },
  "medicine.reminder": {
    key: "medicine.reminder",
    type: "MEDICINE_REMINDER",
    category: "reminders",
    label: "Medicine reminder",
    title: "Medicine reminder",
    confidential: true,
    body: (v) => `Medicine reminder for today, as prescribed by ${v.doctor}:\n${v.medicines}\nTake your medicines as prescribed. For any concern, talk to your doctor.`,
    sample: { doctor: "Dr. Arjun Deshpande", medicines: "• Paracetamol 650 (650 mg) 1-0-1, after food" },
  },
} satisfies Record<string, Template>;

export type TemplateKey = keyof typeof TEMPLATES;

export function renderTemplate(key: TemplateKey, vars: TemplateVars) {
  const t: Template = TEMPLATES[key];
  return {
    type: t.type,
    title: t.title,
    body: t.body(vars),
    buttons: t.buttons?.(vars) ?? [],
    confidential: !!t.confidential,
    attachment: t.attachment ?? null,
    category: t.category,
  };
}

/** Bot texts that are not notifications. */
export const BOT_TEXT = {
  menu: (clinic: string) => `Namaste! This is ${clinic} on WhatsApp.\nHow can we help you today?`,
  noAdvice:
    "Sorry, I can only help with the options below. I can't give medical advice. For a medical question, choose Talk to clinic and the doctor will reply.",
  optedOut: "You have unsubscribed from clinic messages. You will not receive reminders or updates. Reply START anytime to subscribe again.",
  optedIn: "Welcome back! You will receive appointment updates, prescriptions and bills on WhatsApp again. Reply STOP anytime to unsubscribe.",
  stillOptedOut: "You are unsubscribed from clinic messages. Reply START to subscribe again.",
};

export const MAIN_MENU: Button[] = [
  { id: "m:book", title: "Book appointment" },
  { id: "m:upcoming", title: "My appointments" },
  { id: "m:reschedule", title: "Reschedule" },
  { id: "m:cancel", title: "Cancel appointment" },
  { id: "m:bills", title: "My bills" },
  { id: "m:rx", title: "My prescriptions" },
  { id: "m:talk", title: "Talk to clinic" },
  { id: "m:feedback", title: "Give feedback" },
];

/** Words that trigger the emergency disclaimer. Deterministic keyword match, no AI. */
export const EMERGENCY_WORDS = [
  "emergency",
  "urgent",
  "chest pain",
  "heart attack",
  "can't breathe",
  "cannot breathe",
  "breathless",
  "unconscious",
  "fainted",
  "seizure",
  "stroke",
  "bleeding",
  "accident",
  "suicide",
  "poison",
  "ambulance",
  "112",
];
