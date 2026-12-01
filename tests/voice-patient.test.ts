import { describe, expect, it } from "vitest";
import { isSaveCommand, parseSpokenPatient, stripSaveCommand } from "@/lib/voice-patient";

describe("voice registration parser", () => {
  it("reads a plain English sentence", () => {
    expect(parseSpokenPatient("Ramesh Kumar 45 years male mobile 98765 43210")).toEqual({
      fullName: "Ramesh Kumar",
      ageYears: 45,
      gender: "MALE",
      mobile: "9876543210",
    });
  });

  it("reads keywords in any order, with digits spoken one by one", () => {
    expect(parseSpokenPatient("phone number 9 8 7 6 5 4 3 2 1 0, name Sunita Devi, female, age is 32")).toEqual({
      fullName: "Sunita Devi",
      ageYears: 32,
      gender: "FEMALE",
      mobile: "9876543210",
    });
  });

  it("understands Hinglish", () => {
    expect(parseSpokenPatient("naam Anil Sharma umar 50 saal purush mobile 9123456789")).toEqual({
      fullName: "Anil Sharma",
      ageYears: 50,
      gender: "MALE",
      mobile: "9123456789",
    });
  });

  it("understands Hindi in Devanagari", () => {
    expect(parseSpokenPatient("नाम राहुल वर्मा उम्र ४० साल पुरुष मोबाइल 9988776655")).toEqual({
      fullName: "राहुल वर्मा",
      ageYears: 40,
      gender: "MALE",
      mobile: "9988776655",
    });
  });

  it("handles 'double' and number words, +91 and a bare age", () => {
    expect(parseSpokenPatient("patient Priya Nair 28 female number double nine eight seven six five four three two one").mobile).toBe("9987654321");
    expect(parseSpokenPatient("Priya Nair, 28, mahila, +91 98765 43210")).toEqual({
      fullName: "Priya Nair",
      ageYears: 28,
      gender: "FEMALE",
      mobile: "9876543210",
    });
  });

  it("leaves out what it did not hear, and rejects impossible values", () => {
    expect(parseSpokenPatient("Kiran Rao")).toEqual({ fullName: "Kiran Rao" });
    expect(parseSpokenPatient("Kiran Rao age 150 mobile 12345")).toEqual({ fullName: "Kiran Rao" });
  });

  it("detects and strips the spoken save command", () => {
    expect(isSaveCommand("Ramesh Kumar 45 male 9876543210 save")).toBe(true);
    expect(isSaveCommand("haan")).toBe(true);
    expect(isSaveCommand("रजिस्टर करो")).toBe(true);
    expect(isSaveCommand("Ramesh Kumar 45 male")).toBe(false);
    expect(parseSpokenPatient(stripSaveCommand("Ramesh Kumar 45 male 98765 43210 save karo"))).toEqual({
      fullName: "Ramesh Kumar",
      ageYears: 45,
      gender: "MALE",
      mobile: "9876543210",
    });
  });
});

describe("Gemini answer filter", () => {
  it("keeps only values that pass the register rules", async () => {
    const { sanitizeAiPatient } = await import("@/server/ai/gemini-patient");
    expect(sanitizeAiPatient({ fullName: " Ramesh  Kumar ", ageYears: 45, gender: "MALE", mobile: "+91 98765-43210" })).toEqual({
      fullName: "Ramesh Kumar",
      ageYears: 45,
      gender: "MALE",
      mobile: "9876543210",
    });
    expect(sanitizeAiPatient({ fullName: "R2", ageYears: 300, gender: "X", mobile: "12345" })).toEqual({});
    expect(sanitizeAiPatient("not json")).toEqual({});
  });
});
