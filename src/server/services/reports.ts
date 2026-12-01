import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, textContains } from "@/lib/db";
import { addDays, dayRange, toDateKey } from "@/lib/time";
import { assertCan, type ActorContext } from "./context";
import { assertFeature } from "./plan";

/** Clinic Admin reporting. Aggregates only; no medical content. */
export async function getReports(actor: ActorContext, opts: { days?: number } = {}) {
  assertCan(actor, "reports.view");
  await assertFeature(actor.clinicId, "reports");
  const days = opts.days ?? 30;
  const today = toDateKey();
  const from = addDays(today, -(days - 1));
  const start = dayRange(from).start;
  const clinicId = actor.clinicId;

  const [payments, invoices, appts, doctors, feedback, notifications] = await Promise.all([
    db.payment.findMany({ where: { clinicId, paidAt: { gte: start } }, select: { amount: true, method: true, status: true, paidAt: true } }),
    db.invoice.findMany({ where: { clinicId, issuedAt: { gte: start }, status: { not: "CANCELLED" } }, select: { total: true, amountPaid: true, issuedAt: true } }),
    db.appointment.findMany({ where: { clinicId, startsAt: { gte: start, lt: dayRange(today).end } }, select: { status: true, source: true, type: true, doctorId: true } }),
    db.doctorProfile.findMany({ where: { clinicId }, select: { id: true, user: { select: { name: true } } } }),
    db.feedback.findMany({
      where: { clinicId, createdAt: { gte: start } },
      select: { rating: true, comment: true, createdAt: true, patient: { select: { fullName: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.notification.groupBy({ by: ["status"], where: { clinicId, createdAt: { gte: start } }, _count: true }),
  ]);

  const revenue = Array.from({ length: days }, (_, i) => ({ date: addDays(from, i), collected: 0, billed: 0 }));
  const byDate = new Map(revenue.map((r) => [r.date, r]));
  for (const p of payments) if (p.status === "SUCCESS") byDate.get(toDateKey(p.paidAt))!.collected += p.amount;
  for (const inv of invoices) byDate.get(toDateKey(inv.issuedAt))!.billed += inv.total;

  const methods = (["CASH", "UPI", "CARD"] as const).map((m) => {
    const rows = payments.filter((p) => p.method === m && p.status === "SUCCESS");
    return { method: m, count: rows.length, amount: rows.reduce((a, b) => a + b.amount, 0) };
  });
  const reversed = payments.filter((p) => p.status === "REVERSED");

  const count = <T extends string>(key: (a: (typeof appts)[number]) => T) => {
    const m = new Map<T, number>();
    for (const a of appts) m.set(key(a), (m.get(key(a)) ?? 0) + 1);
    return m;
  };
  const byStatus = count((a) => a.status);
  const bySource = count((a) => a.source);
  const byType = count((a) => a.type);
  const doctorRows = doctors.map((d) => {
    const rows = appts.filter((a) => a.doctorId === d.id);
    return {
      name: d.user.name,
      total: rows.length,
      completed: rows.filter((a) => a.status === "COMPLETED").length,
      noShow: rows.filter((a) => a.status === "NO_SHOW").length,
    };
  });
  const closed = (byStatus.get("COMPLETED") ?? 0) + (byStatus.get("NO_SHOW") ?? 0);

  return {
    days,
    from,
    revenue,
    totals: {
      collected: revenue.reduce((a, b) => a + b.collected, 0),
      billed: revenue.reduce((a, b) => a + b.billed, 0),
      outstanding: invoices.reduce((a, b) => a + (b.total - b.amountPaid), 0),
      reversedCount: reversed.length,
      reversedAmount: reversed.reduce((a, b) => a + b.amount, 0),
    },
    methods,
    appointments: {
      total: appts.length,
      byStatus: Object.fromEntries(byStatus),
      bySource: Object.fromEntries(bySource),
      byType: Object.fromEntries(byType),
      noShowRate: closed ? Math.round(((byStatus.get("NO_SHOW") ?? 0) / closed) * 100) : 0,
      byDoctor: doctorRows,
    },
    feedback: {
      count: feedback.length,
      average: feedback.length ? Math.round((feedback.reduce((a, b) => a + b.rating, 0) / feedback.length) * 10) / 10 : null,
      recent: feedback.slice(0, 5),
    },
    notifications: Object.fromEntries(notifications.map((n) => [n.status, n._count])),
  };
}

export const AUDIT_PAGE_SIZE = 20;

const auditFilter = z.object({
  q: z.string().trim().max(60).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(1),
});

/** Recent audit activity. Metadata never contains medical content (see services). */
export async function listAuditLog(actor: ActorContext, raw: z.input<typeof auditFilter>) {
  assertCan(actor, "auditLog.view");
  await assertFeature(actor.clinicId, "auditLog");
  const f = auditFilter.parse(raw);
  const page = f.page ?? 1;
  const where: Prisma.AuditLogWhereInput = { clinicId: actor.clinicId };
  if (f.q) where.OR = [{ action: textContains(f.q) }, { entityType: textContains(f.q) }, { actor: { name: textContains(f.q) } }];
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      select: { id: true, action: true, entityType: true, entityId: true, metadata: true, ipAddress: true, createdAt: true, actor: { select: { name: true, role: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
    }),
    db.auditLog.count({ where }),
  ]);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)), q: f.q };
}

export async function getNotificationOverview(actor: ActorContext) {
  assertCan(actor, "notifications.manage");
  const [clinic, queue, counts] = await Promise.all([
    db.clinic.findUniqueOrThrow({
      where: { id: actor.clinicId },
      select: {
        name: true,
        notifyAppointments: true,
        notifyPrescriptions: true,
        notifyBilling: true,
        appointmentReminders: true,
        reminderHoursBefore: true,
        medicineReminders: true,
        followUpReminders: true,
        feedbackRequests: true,
        emergencyMessage: true,
      },
    }),
    db.notification.findMany({
      where: { clinicId: actor.clinicId },
      select: {
        id: true,
        type: true,
        status: true,
        title: true,
        templateKey: true,
        dedupeKey: true,
        lastError: true,
        attempts: true,
        createdAt: true,
        sentAt: true,
        patient: { select: { fullName: true, patientCode: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.notification.groupBy({ by: ["status"], where: { clinicId: actor.clinicId }, _count: true }),
  ]);
  return { clinic, queue, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) as Record<string, number> };
}
