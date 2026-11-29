import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getPlan, hasFeature, PLANS } from "@/lib/plans";
import { addDays, toDateKey } from "@/lib/time";
import { createAppointment } from "@/server/services/appointments";
import { listFollowUps } from "@/server/services/followups";
import { escalateToDoctor } from "@/server/services/inbox";
import { getReports, listAuditLog } from "@/server/services/reports";
import { createStaff, setStaffActive } from "@/server/services/settings";
import { expectAppError, makeClinic, makePatient, resetDb } from "./helpers";

describe("plan definitions", () => {
  it("has three plans with WhatsApp in all and increasing features", () => {
    expect(PLANS.map((p) => p.id)).toEqual(["BASIC", "PRO", "PRO_MAX"]);
    expect(getPlan("BASIC").features).toEqual([]);
    for (const f of getPlan("PRO").features) expect(getPlan("PRO_MAX").features).toContain(f);
    expect(hasFeature("PRO", "followUps")).toBe(true);
    expect(hasFeature("BASIC", "followUps")).toBe(false);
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
    await expectAppError(listFollowUps(c.asReceptionist), "FORBIDDEN");
    await expectAppError(getReports(c.asAdmin), "FORBIDDEN");
    await expectAppError(escalateToDoctor(c.asReceptionist, { conversationId: "x", doctorId: c.doctor.id }), "FORBIDDEN");
    // In-person booking (core) still works.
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
