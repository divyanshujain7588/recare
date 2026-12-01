import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { formatPaise } from "@/lib/format";
import { addDays, dayRange, formatDateKey, formatDateTime, toDateKey } from "@/lib/time";
import { clinicHas } from "@/server/services/plan";
import { getProvider, toE164 } from "./provider";
import { renderTemplate, TEMPLATES, type TemplateCategory, type TemplateKey, type TemplateVars } from "./templates";

/**
 * Notification engine.
 *
 * 1. Business events call `enqueue` inside their own transaction. Each notification has a unique dedupeKey,
 *    so the same event can never queue twice (retries, double clicks, re-running reminders).
 * 2. After the transaction commits, the caller passes the new ids to `deliverNotifications`, which re-checks
 *    consent and sends through the configured provider (the mock provider by default).
 * 3. Scheduled reminders are produced by `runScheduledReminders`, which an admin can trigger from the
 *    Notifications page or `npm run notifications:run`. No background worker is needed.
 */

type Tx = Prisma.TransactionClient | typeof db;

const CATEGORY_SETTING: Record<TemplateCategory, keyof ClinicSettings> = {
  appointments: "notifyAppointments",
  visit: "notifyAppointments",
  prescriptions: "notifyPrescriptions",
  billing: "notifyBilling",
  reminders: "appointmentReminders", // refined per template below
};

type ClinicSettings = {
  notifyAppointments: boolean;
  notifyPrescriptions: boolean;
  notifyBilling: boolean;
  appointmentReminders: boolean;
  medicineReminders: boolean;
  followUpReminders: boolean;
};

function settingFor(key: TemplateKey, category: TemplateCategory): keyof ClinicSettings {
  if (key === "medicine.reminder") return "medicineReminders";
  if (key === "followup.due" || key === "followup.reminder") return "followUpReminders";
  return CATEGORY_SETTING[category];
}

export type EnqueueInput = {
  clinicId: string;
  patientId: string;
  template: TemplateKey;
  vars: TemplateVars;
  dedupeKey: string;
  appointmentId?: string | null;
  prescriptionId?: string | null;
  invoiceId?: string | null;
  scheduledFor?: Date | null;
};

/** Queues one notification. Returns its id when it should be delivered, otherwise null (duplicate or skipped). */
export async function enqueue(tx: Tx, input: EnqueueInput): Promise<string | null> {
  const existing = await tx.notification.findUnique({ where: { dedupeKey: input.dedupeKey }, select: { id: true } });
  if (existing) return null;

  const [patient, clinic] = await Promise.all([
    tx.patient.findUniqueOrThrow({ where: { id: input.patientId }, select: { whatsappConsent: true, whatsappOptOutAt: true } }),
    tx.clinic.findUniqueOrThrow({
      where: { id: input.clinicId },
      select: {
        notifyAppointments: true,
        notifyPrescriptions: true,
        notifyBilling: true,
        appointmentReminders: true,
        medicineReminders: true,
        followUpReminders: true,
      },
    }),
  ]);
  const t = renderTemplate(input.template, input.vars);
  let skip: string | null = null;
  if (!patient.whatsappConsent) skip = patient.whatsappOptOutAt ? "Patient opted out (STOP)" : "No WhatsApp consent";
  else if (!clinic[settingFor(input.template, t.category)]) skip = "Disabled in clinic notification settings";

  const n = await tx.notification.create({
    data: {
      clinicId: input.clinicId,
      patientId: input.patientId,
      appointmentId: input.appointmentId ?? null,
      prescriptionId: input.prescriptionId ?? null,
      invoiceId: input.invoiceId ?? null,
      channel: "WHATSAPP",
      type: t.type,
      templateKey: input.template,
      title: t.title,
      body: t.body,
      dedupeKey: input.dedupeKey,
      status: skip ? "SKIPPED" : "PENDING",
      lastError: skip,
      scheduledFor: input.scheduledFor ?? null,
    },
    select: { id: true },
  });
  return skip ? null : n.id;
}

/** Sends queued notifications through the provider. Safe to call repeatedly: only PENDING rows are sent. */
export async function deliverNotifications(ids: (string | null | undefined)[]) {
  const results = { sent: 0, skipped: 0, failed: 0 };
  for (const id of ids) {
    if (!id) continue;
    const n = await db.notification.findUnique({
      where: { id },
      include: {
        patient: { select: { id: true, mobile: true, whatsappConsent: true, whatsappOptOutAt: true } },
        appointment: { select: { id: true, doctorId: true } },
      },
    });
    if (!n || n.status !== "PENDING" || !n.patient) continue;
    if (n.scheduledFor && n.scheduledFor > new Date()) continue;
    // Consent can change between queueing and sending (STOP).
    if (!n.patient.whatsappConsent) {
      await db.notification.update({
        where: { id },
        data: { status: "SKIPPED", lastError: n.patient.whatsappOptOutAt ? "Patient opted out (STOP)" : "No WhatsApp consent" },
      });
      results.skipped++;
      continue;
    }
    const key = n.templateKey as TemplateKey;
    const t = TEMPLATES[key] as { confidential?: boolean; attachment?: string };
    // Buttons are rebuilt from the linked appointment, so they always point at real records.
    let buttons = renderTemplate(key, { appointmentId: n.appointment?.id ?? "", doctorId: n.appointment?.doctorId ?? "" }).buttons;
    if (key === "consultation.completed") {
      const clinic = await db.clinic.findUniqueOrThrow({ where: { id: n.clinicId }, select: { feedbackRequests: true } });
      if (!clinic.feedbackRequests || !(await clinicHas(n.clinicId, "feedback"))) buttons = buttons.filter((b) => !b.id.startsWith("fb:"));
    }
    try {
      await db.$transaction(async (tx) => {
        const res = await getProvider().send(
          {
            clinicId: n.clinicId,
            patientId: n.patient!.id,
            to: toE164(n.patient!.mobile),
            body: n.body,
            buttons,
            attachment:
              t.attachment === "PRESCRIPTION" && n.prescriptionId
                ? { type: "PRESCRIPTION", id: n.prescriptionId }
                : t.attachment === "INVOICE" && n.invoiceId
                  ? { type: "INVOICE", id: n.invoiceId }
                  : null,
            confidential: !!t.confidential,
            templateName: n.templateKey,
            notificationId: n.id,
          },
          tx,
        );
        await tx.notification.update({
          where: { id },
          data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, providerMessageId: res.providerMessageId, lastError: null },
        });
      });
      results.sent++;
    } catch (err) {
      const attempts = n.attempts + 1;
      await db.notification.update({
        where: { id },
        data: { attempts, lastError: (err as Error).message.slice(0, 300), status: attempts >= 3 ? "FAILED" : "PENDING" },
      });
      results.failed++;
    }
  }
  return results;
}

/** Delivers everything that is due (pending and not yet scheduled for the future). */
export async function processQueue(clinicId?: string) {
  const due = await db.notification.findMany({
    where: {
      status: "PENDING",
      attempts: { lt: 3 },
      ...(clinicId ? { clinicId } : {}),
      OR: [{ scheduledFor: null }, { scheduledFor: { lte: new Date() } }],
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  return deliverNotifications(due.map((d) => d.id));
}

// ─── Event helpers (called inside business transactions) ────────────────

const MODE = { AUDIO: "online audio", VIDEO: "online video", CHAT: "online chat" } as const;

export async function queueAppointmentNotice(
  tx: Tx,
  appointmentId: string,
  kind: "booked" | "rescheduled" | "cancelled",
  opts: { previousStartsAt?: Date } = {},
) {
  const a = await tx.appointment.findUniqueOrThrow({
    where: { id: appointmentId },
    select: {
      id: true,
      clinicId: true,
      patientId: true,
      startsAt: true,
      type: true,
      onlineMode: true,
      meetingLink: true,
      followUpOfId: true,
      patient: { select: { fullName: true } },
      doctor: { select: { user: { select: { name: true } } } },
      clinic: { select: { name: true } },
    },
  });
  const vars: TemplateVars = {
    patient: a.patient.fullName.split(" ")[0]!,
    doctor: a.doctor.user.name,
    clinic: a.clinic.name,
    when: formatDateTime(opts.previousStartsAt && kind === "cancelled" ? opts.previousStartsAt : a.startsAt),
    kind: a.type === "ONLINE" && a.onlineMode ? MODE[a.onlineMode] : a.followUpOfId ? "follow-up" : "clinic",
    link: a.meetingLink ?? "",
    appointmentId: a.id,
  };
  const template = `appointment.${kind}` as TemplateKey;
  const dedupeKey =
    kind === "rescheduled" ? `appt-rescheduled:${a.id}:${a.startsAt.toISOString()}` : `appt-${kind}:${a.id}`;
  return enqueue(tx, { clinicId: a.clinicId, patientId: a.patientId, template, vars, dedupeKey, appointmentId: a.id });
}

export async function queuePrescriptionNotice(tx: Tx, prescriptionId: string, corrected: boolean) {
  const rx = await tx.prescription.findUniqueOrThrow({
    where: { id: prescriptionId },
    select: { id: true, clinicId: true, patientId: true, consultation: { select: { appointmentId: true } }, doctor: { select: { user: { select: { name: true } } } } },
  });
  return enqueue(tx, {
    clinicId: rx.clinicId,
    patientId: rx.patientId,
    template: "prescription.issued",
    vars: { doctor: rx.doctor.user.name, corrected: corrected ? "yes" : "" },
    dedupeKey: `rx-issued:${rx.id}`,
    appointmentId: rx.consultation.appointmentId,
    prescriptionId: rx.id,
  });
}

export async function queueInvoiceNotice(tx: Tx, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { id: true, clinicId: true, patientId: true, appointmentId: true, invoiceNumber: true, total: true, amountPaid: true },
  });
  return enqueue(tx, {
    clinicId: inv.clinicId,
    patientId: inv.patientId,
    template: "invoice.generated",
    vars: { invoiceNumber: inv.invoiceNumber, total: formatPaise(inv.total), balance: formatPaise(inv.total - inv.amountPaid) },
    dedupeKey: `invoice:${inv.id}`,
    appointmentId: inv.appointmentId,
    invoiceId: inv.id,
  });
}

const METHOD = { CASH: "cash", UPI: "UPI", CARD: "card", ONLINE: "online" } as const;

export async function queuePaymentNotice(tx: Tx, paymentId: string) {
  const p = await tx.payment.findUniqueOrThrow({
    where: { id: paymentId },
    select: { id: true, amount: true, method: true, invoice: { select: { id: true, clinicId: true, patientId: true, invoiceNumber: true, total: true, amountPaid: true, appointmentId: true } } },
  });
  const balance = p.invoice.total - p.invoice.amountPaid;
  return enqueue(tx, {
    clinicId: p.invoice.clinicId,
    patientId: p.invoice.patientId,
    template: "payment.recorded",
    vars: {
      amount: formatPaise(p.amount),
      method: METHOD[p.method],
      invoiceNumber: p.invoice.invoiceNumber,
      balanceLine: balance > 0 ? `Balance due: ${formatPaise(balance)}.` : "Your bill is fully paid.",
    },
    dedupeKey: `payment:${p.id}`,
    appointmentId: p.invoice.appointmentId,
    invoiceId: p.invoice.id,
  });
}

export async function queueVisitCompleted(tx: Tx, appointmentId: string, followUpDate: string | null) {
  const a = await tx.appointment.findUniqueOrThrow({
    where: { id: appointmentId },
    select: { id: true, clinicId: true, patientId: true, patient: { select: { fullName: true } }, clinic: { select: { name: true } } },
  });
  return enqueue(tx, {
    clinicId: a.clinicId,
    patientId: a.patientId,
    template: "consultation.completed",
    vars: {
      clinic: a.clinic.name,
      patient: a.patient.fullName.split(" ")[0]!,
      followUp: followUpDate ? formatDateKey(followUpDate) : "",
      appointmentId: a.id,
    },
    dedupeKey: `visit-done:${a.id}`,
    appointmentId: a.id,
  });
}

// ─── Scheduled reminders ────────────────────────────────────────────────

/** The follow-up reminder goes this many days before the follow-up date. */
export const FOLLOW_UP_DAYS_BEFORE = 2;

export type ReminderRun = { appointmentReminders: number; followUps: number; medicineReminders: number; delivered: number; skipped: number };

/**
 * Finds reminders that are due and queues them (deduplicated), then delivers the queue.
 * `lookaheadHours` lets a demo treat later appointments and follow-ups as due now.
 */
export async function runScheduledReminders(clinicId: string, opts: { lookaheadHours?: number; now?: Date } = {}): Promise<ReminderRun> {
  const now = opts.now ?? new Date();
  const clinic = await db.clinic.findUniqueOrThrow({
    where: { id: clinicId },
    select: { name: true, reminderHoursBefore: true, appointmentReminders: true, followUpReminders: true, medicineReminders: true },
  });
  const horizonHours = Math.max(clinic.reminderHoursBefore, opts.lookaheadHours ?? 0);
  const horizon = new Date(now.getTime() + horizonHours * 3600_000);
  const today = toDateKey(now);
  const ids: (string | null)[] = [];
  const out = { appointmentReminders: 0, followUps: 0, medicineReminders: 0 };

  // 1. Upcoming appointments.
  const upcoming = await db.appointment.findMany({
    where: { clinicId, status: "BOOKED", startsAt: { gt: now, lte: horizon } },
    select: { id: true, patientId: true, startsAt: true, doctor: { select: { user: { select: { name: true } } } } },
  });
  for (const a of upcoming) {
    const id = await enqueue(db, {
      clinicId,
      patientId: a.patientId,
      template: "appointment.reminder",
      vars: { doctor: a.doctor.user.name, clinic: clinic.name, when: formatDateTime(a.startsAt), appointmentId: a.id },
      dedupeKey: `appt-reminder:${a.id}`,
      appointmentId: a.id,
    });
    if (id) out.appointmentReminders++;
    ids.push(id);
  }

  // 2. Follow-ups not booked yet: one WhatsApp reminder FOLLOW_UP_DAYS_BEFORE days ahead (every plan).
  //    The dedupe key makes it go once, on the first run inside that window.
  const followUpUntil = toDateKey(new Date(Math.max(horizon.getTime(), now.getTime() + FOLLOW_UP_DAYS_BEFORE * 24 * 3600_000)));
  const followUps = await db.consultation.findMany({
    where: {
      clinicId,
      status: "COMPLETED",
      followUpDate: { gte: today, lte: followUpUntil },
      appointment: { followUps: { none: { status: { notIn: ["CANCELLED", "NO_SHOW"] } } } },
    },
    select: { id: true, patientId: true, appointmentId: true, followUpDate: true, doctorId: true, doctor: { select: { user: { select: { name: true } } } } },
  });
  for (const c of followUps) {
    const id = await enqueue(db, {
      clinicId,
      patientId: c.patientId,
      template: "followup.due",
      vars: { doctor: c.doctor.user.name, date: formatDateKey(c.followUpDate!), doctorId: c.doctorId, appointmentId: c.appointmentId },
      dedupeKey: `followup:${c.id}`,
      appointmentId: c.appointmentId,
    });
    if (id) out.followUps++;
    ids.push(id);
  }

  // 2b. Follow-up dates entered at the front desk: same timing, skipped once the patient has a visit booked.
  const deskFollowUps = await db.patient.findMany({
    where: {
      clinicId,
      nextFollowUpDate: { gte: today, lte: followUpUntil },
      appointments: { none: { status: { notIn: ["CANCELLED", "NO_SHOW"] }, startsAt: { gte: dayRange(today).start } } },
    },
    select: { id: true, nextFollowUpDate: true },
  });
  if (deskFollowUps.length) {
    const doctors = await db.doctorProfile.findMany({ where: { clinicId, user: { isActive: true } }, select: { id: true }, take: 2 });
    for (const p of deskFollowUps) {
      const id = await enqueue(db, {
        clinicId,
        patientId: p.id,
        template: "followup.reminder",
        vars: { clinic: clinic.name, date: formatDateKey(p.nextFollowUpDate!), doctorId: doctors.length === 1 ? doctors[0]!.id : "" },
        dedupeKey: `followup:patient:${p.id}:${p.nextFollowUpDate}`,
      });
      if (id) out.followUps++;
      ids.push(id);
    }
  }

  // 3. Medicine reminders: one per active issued prescription per day.
  const recent = await db.prescription.findMany({
    where: { clinicId, status: "ISSUED", issuedAt: { gte: dayRange(addDays(today, -90)).start } },
    select: {
      id: true,
      patientId: true,
      issuedAt: true,
      doctor: { select: { user: { select: { name: true } } } },
      consultation: { select: { appointmentId: true } },
      items: { select: { medicineName: true, dosage: true, frequency: true, durationDays: true, timing: true }, orderBy: { sortOrder: "asc" } },
    },
  });
  for (const rx of recent) {
    const start = toDateKey(rx.issuedAt!);
    const active = rx.items.filter((i) => !/sos/i.test(i.frequency) && addDays(start, i.durationDays - 1) >= today);
    if (!active.length || start > today) continue;
    const id = await enqueue(db, {
      clinicId,
      patientId: rx.patientId,
      template: "medicine.reminder",
      vars: {
        doctor: rx.doctor.user.name,
        medicines: active.map((i) => `• ${i.medicineName} (${i.dosage}) ${i.frequency}${i.timing ? `, ${i.timing.toLowerCase()}` : ""}`).join("\n"),
      },
      dedupeKey: `med:${rx.id}:${today}`,
      appointmentId: rx.consultation.appointmentId,
      prescriptionId: rx.id,
    });
    if (id) out.medicineReminders++;
    ids.push(id);
  }

  const delivered = await deliverNotifications(ids);
  await processQueue(clinicId); // anything else still pending (e.g. earlier failures)
  return { ...out, delivered: delivered.sent, skipped: delivered.skipped };
}
