import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getPlan, hasFeature, PLANS } from "@/lib/plans";
import { addDays, toDateKey } from "@/lib/time";
import { createAppointment } from "@/server/services/appointments";
import { listFollowUps } from "@/server/services/followups";
import { escalateToDoctor } from "@/server/services/inbox";
import { getReports, listAuditLog } from "@/server/services/reports";
import { createStaff, setEnabledFeatures, setStaffActive } from "@/server/services/settings";
import { completeConsultation } from "@/server/services/consultations";
import { runScheduledReminders } from "@/server/notifications/service";
import { expectAppError, makeClinic, makePatient, resetDb, startVisit } from "./helpers";

describe("plan definitions", () => {
  it("has three plans with WhatsApp in all and increasing features", () => {
    expect(PLANS.map((p) => p.id)).toEqual(["BASIC", "PRO", "PRO_MAX"]);
    expect(getPlan("BASIC").features).toEqual(["aiVoice"]); // smart voice is in every plan (off until switched on)
    for (const f of getPlan("PRO").features) expect(getPlan("PRO_MAX").features).toContain(f);
    expect(hasFeature("PRO", "reports")).toBe(true);
    expect(hasFeature("BASIC", "reports")).toBe(false);
    // Follow-ups are core now: in every plan, not a plan feature.
    expect(PLANS.every((p) => !(p.features as string[]).includes("followUps"))).toBe(true);
    expect(hasFeature("PRO_MAX", "labTests")).toBe(false); // coming soon
    expect(PLANS.every((p) => p.price === null)).toBe(true); // pricing not decided yet
  });
});

describe("plan enforcement on the server", () => {
  let c: Awaited<ReturnType<typeof makeClinic>>;
  beforeEach(async () => {
    await resetDb();
    c = await makeClinic("A");
    await db.clinic.update({ where: { id: c.clinic.id }, data: { plan: "BASIC" } });
  });

  it("locks Pro features on Basic", async () => {
    const p = await makePatient(c.clinic.id);
    const date = addDays(toDateKey(), 1);
    await expectAppError(
      createAppointment(c.asReceptionist, { patientId: p.id, doctorId: c.doctor.id, date, time: "10:00", type: "ONLINE", onlineMode: "VIDEO" }),
      "FORBIDDEN",
    );
    await expectAppError(getReports(c.asAdmin), "FORBIDDEN");
    await expectAppError(escalateToDoctor(c.asReceptionist, { conversationId: "x", doctorId: c.doctor.id }), "FORBIDDEN");
    // Core features still work on Basic: in-person booking and follow-ups.
    expect(await listFollowUps(c.asReceptionist)).toEqual([]);
    expect(await createAppointment(c.asReceptionist, { patientId: p.id, doctorId: c.doctor.id, date, time: "10:00", type: "IN_PERSON" })).toBeTruthy();
  });

  it("keeps the audit log for Pro Max only", async () => {
    await db.clinic.update({ where: { id: c.clinic.id }, data: { plan: "PRO" } });
    expect(await getReports(c.asAdmin)).toBeTruthy();
    await expectAppError(listAuditLog(c.asAdmin, {}), "FORBIDDEN");
    await db.clinic.update({ where: { id: c.clinic.id }, data: { plan: "PRO_MAX" } });
    expect(await listAuditLog(c.asAdmin, {})).toBeTruthy();
  });

  it("enforces the doctor limit", async () => {
    // Basic allows 1 doctor and the clinic already has one.
    const doctor = { name: "Dr. Second", email: `second-${Date.now()}@test.local`, role: "DOCTOR", password: "Welcome123", specialization: "ENT" };
    await expectAppError(createStaff(c.asAdmin, doctor), "CONFLICT");
    await db.clinic.update({ where: { id: c.clinic.id }, data: { plan: "PRO" } });
    const added = await createStaff(c.asAdmin, doctor);
    await setStaffActive(c.asAdmin, { userId: added.id, isActive: false });
    await db.clinic.update({ where: { id: c.clinic.id }, data: { plan: "BASIC" } });
    await expectAppError(setStaffActive(c.asAdmin, { userId: added.id, isActive: true }), "CONFLICT");
  });
});

describe("extra feature switches", () => {
  let c: Awaited<ReturnType<typeof makeClinic>>;
  beforeEach(async () => {
    await resetDb();
    c = await makeClinic("A"); // Pro Max
  });

  it("keeps extras off until the clinic switches them on", async () => {
    await db.clinic.update({ where: { id: c.clinic.id }, data: { enabledFeatures: "" } });
    await expectAppError(getReports(c.asAdmin), "FORBIDDEN");
    await expectAppError(listAuditLog(c.asAdmin, {}), "FORBIDDEN");
    await setEnabledFeatures(c.asAdmin, ["reports"]);
    expect(await getReports(c.asAdmin)).toBeTruthy();
    await expectAppError(listAuditLog(c.asAdmin, {}), "FORBIDDEN");
  });

  it("only switches on what the plan includes, and only for the Clinic Admin", async () => {
    await db.clinic.update({ where: { id: c.clinic.id }, data: { plan: "PRO" } });
    const res = await setEnabledFeatures(c.asAdmin, ["reports", "auditLog", "labTests"]);
    expect(res.enabled).toEqual(["reports"]);
    await expectAppError(setEnabledFeatures(c.asReceptionist, ["reports"]), "FORBIDDEN");
    await expect(setEnabledFeatures(c.asAdmin, ["notAFeature"])).rejects.toThrow();
  });
});

describe("follow-up reminder timing", () => {
  it("sends the follow-up reminder 2 days before, once, on every plan", async () => {
    await resetDb();
    const c = await makeClinic("A");
    await db.clinic.update({ where: { id: c.clinic.id }, data: { plan: "BASIC", enabledFeatures: "" } });
    const soon = await makePatient(c.clinic.id, "Due In Two Days");
    const later = await makePatient(c.clinic.id, "Due In Three Days");
    for (const [p, days] of [[soon, 2], [later, 3]] as const) {
      const visit = await startVisit(c, p.id);
      await completeConsultation(c.asDoctor, { appointmentId: visit, diagnosis: "Check-up", followUpDate: addDays(toDateKey(), days) });
    }
    const run = await runScheduledReminders(c.clinic.id);
    expect(run.followUps).toBe(1);
    const sent = await db.notification.findMany({ where: { clinicId: c.clinic.id, type: "FOLLOW_UP" }, select: { patientId: true } });
    expect(sent.map((n) => n.patientId)).toEqual([soon.id]);
    expect((await runScheduledReminders(c.clinic.id)).followUps).toBe(0);
    // Each visit also sent its thank-you right away.
    expect(await db.notification.count({ where: { clinicId: c.clinic.id, type: "CONSULTATION_COMPLETED" } })).toBe(2);
  });
});
