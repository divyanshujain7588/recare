import { describe, expect, it } from "vitest";
import { generateSlotTimes, nextQueueStatus, overlaps } from "@/lib/scheduling";
import { addDays, clinicDateTime, computeAge, dayOfWeek, toDateKey, toTimeKey } from "@/lib/time";
import { patientSchema } from "@/lib/validation/schemas";

describe("slot generation", () => {
  it("creates slots that fully fit inside each window", () => {
    expect(generateSlotTimes([{ startTime: "10:00", endTime: "11:00" }], 20)).toEqual(["10:00", "10:20", "10:40"]);
    expect(generateSlotTimes([{ startTime: "10:00", endTime: "10:50" }], 20)).toEqual(["10:00", "10:20"]);
  });

  it("merges multiple windows in time order", () => {
    const slots = generateSlotTimes(
      [
        { startTime: "17:00", endTime: "17:30" },
        { startTime: "09:00", endTime: "09:30" },
      ],
      15,
    );
    expect(slots).toEqual(["09:00", "09:15", "17:00", "17:15"]);
  });

  it("returns nothing for an invalid duration", () => {
    expect(generateSlotTimes([{ startTime: "09:00", endTime: "10:00" }], 0)).toEqual([]);
  });
});

describe("overlap detection", () => {
  const t = (hm: string) => clinicDateTime("2026-12-01", hm);
  it("detects overlapping intervals", () => {
    expect(overlaps(t("10:00"), t("10:15"), t("10:10"), t("10:25"))).toBe(true);
    expect(overlaps(t("10:00"), t("10:30"), t("10:10"), t("10:20"))).toBe(true);
  });
  it("treats back-to-back slots as free", () => {
    expect(overlaps(t("10:00"), t("10:15"), t("10:15"), t("10:30"))).toBe(false);
  });
});

describe("queue transitions", () => {
  it("allows the normal flow", () => {
    expect(nextQueueStatus("WAITING", "start")).toBe("IN_CONSULTATION");
    expect(nextQueueStatus("IN_CONSULTATION", "complete")).toBe("COMPLETED");
    expect(nextQueueStatus("WAITING", "skip")).toBe("SKIPPED");
    expect(nextQueueStatus("SKIPPED", "requeue")).toBe("WAITING");
  });
  it("blocks invalid transitions", () => {
    expect(nextQueueStatus("COMPLETED", "start")).toBeNull();
    expect(nextQueueStatus("WAITING", "complete")).toBeNull();
    expect(nextQueueStatus("IN_CONSULTATION", "remove")).toBeNull();
  });
});

describe("clinic time helpers (IST)", () => {
  it("converts local clinic time to UTC", () => {
    expect(clinicDateTime("2026-12-01", "10:00").toISOString()).toBe("2026-12-01T04:30:00.000Z");
  });
  it("uses the IST calendar day, not the UTC day", () => {
    const lateNightUtc = new Date("2026-12-01T20:00:00Z"); // 01:30 IST on 2 Dec
    expect(toDateKey(lateNightUtc)).toBe("2026-12-02");
    expect(toTimeKey(lateNightUtc)).toBe("01:30");
  });
  it("handles day arithmetic and weekdays", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayOfWeek("2026-11-29")).toBe(0); // Sunday
  });
  it("computes age from DOB or recorded age", () => {
    const now = new Date("2026-11-29T00:00:00Z");
    expect(computeAge({ dateOfBirth: new Date("1990-12-15"), ageYears: null, ageRecordedAt: null }, now)).toBe(35);
    expect(computeAge({ dateOfBirth: null, ageYears: 40, ageRecordedAt: new Date("2024-11-01") }, now)).toBe(42);
  });
});

describe("patient validation", () => {
  const base = { fullName: "Asha Patil", gender: "FEMALE", ageMode: "age", ageYears: 34, mobile: "+91 98765 43210", whatsappConsent: true };
  it("normalises Indian mobile numbers", () => {
    expect(patientSchema.parse(base).mobile).toBe("9876543210");
  });
  it("rejects invalid mobile numbers and ages", () => {
    expect(patientSchema.safeParse({ ...base, mobile: "12345" }).success).toBe(false);
    expect(patientSchema.safeParse({ ...base, ageYears: 150 }).success).toBe(false);
  });
  it("requires a valid date of birth in DOB mode", () => {
    expect(patientSchema.safeParse({ ...base, ageMode: "dob", dateOfBirth: "2099-01-01" }).success).toBe(false);
    expect(patientSchema.safeParse({ ...base, ageMode: "dob", dateOfBirth: "1990-02-30" }).success).toBe(false);
    expect(patientSchema.safeParse({ ...base, ageMode: "dob", dateOfBirth: "1990-02-28" }).success).toBe(true);
  });
});
