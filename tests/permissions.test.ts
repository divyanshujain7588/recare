import { describe, expect, it } from "vitest";
import { can, homePathFor, PERMISSIONS } from "@/lib/auth/permissions";

describe("role permissions", () => {
  it("keeps medical data visible to doctors only", () => {
    expect(can("DOCTOR", "medical.view")).toBe(true);
    expect(can("RECEPTIONIST", "medical.view")).toBe(false);
    expect(can("CLINIC_ADMIN", "medical.view")).toBe(false);
  });

  it("restricts staff and clinic settings management to Clinic Admin", () => {
    expect(can("CLINIC_ADMIN", "staff.manage")).toBe(true);
    expect(can("CLINIC_ADMIN", "settings.manage")).toBe(true);
    expect(can("RECEPTIONIST", "staff.manage")).toBe(false);
    expect(can("RECEPTIONIST", "settings.manage")).toBe(false);
    expect(can("DOCTOR", "staff.manage")).toBe(false);
  });

  it("lets admin and receptionist share the Clinic Panel, and keeps doctors in the Doctor Panel", () => {
    expect(can("CLINIC_ADMIN", "clinicPanel.access")).toBe(true);
    expect(can("RECEPTIONIST", "clinicPanel.access")).toBe(true);
    expect(can("DOCTOR", "clinicPanel.access")).toBe(false);
    expect(can("DOCTOR", "doctorPanel.access")).toBe(true);
    expect(can("RECEPTIONIST", "doctorPanel.access")).toBe(false);
  });

  it("allows front-desk roles to manage appointments and the queue", () => {
    for (const role of ["CLINIC_ADMIN", "RECEPTIONIST"] as const) {
      expect(can(role, "appointment.manage")).toBe(true);
      expect(can(role, "queue.manage")).toBe(true);
      expect(can(role, "patient.create")).toBe(true);
    }
    expect(can("DOCTOR", "appointment.manage")).toBe(false);
  });

  it("only allows the clinic admin to view clinic revenue and the audit log", () => {
    expect(can("CLINIC_ADMIN", "revenue.clinic.view")).toBe(true);
    expect(can("RECEPTIONIST", "revenue.clinic.view")).toBe(false);
    expect(can("RECEPTIONIST", "auditLog.view")).toBe(false);
  });

  it("routes each role to its own panel after login", () => {
    expect(homePathFor("DOCTOR")).toBe("/doctor/dashboard");
    expect(homePathFor("RECEPTIONIST")).toBe("/clinic/dashboard");
    expect(homePathFor("CLINIC_ADMIN")).toBe("/clinic/dashboard");
  });

  it("only references the three known roles", () => {
    for (const roles of Object.values(PERMISSIONS)) {
      for (const r of roles) expect(["CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"]).toContain(r);
    }
  });
});
