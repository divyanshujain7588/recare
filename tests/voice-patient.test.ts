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

describe("voice registration: fillers and register fields", () => {
  const T = "2026-12-01";

  it("drops filler words around the name", () => {
    expect(parseSpokenPatient("start name Divyanshu", T).fullName).toBe("Divyanshu");
    expect(parseSpokenPatient("naam ki Divyanshu", T).fullName).toBe("Divyanshu");
    expect(parseSpokenPatient("patient ka naam Divyanshu Sharma hai aur ye male hain", T)).toMatchObject({ fullName: "Divyanshu Sharma", gender: "MALE" });
    expect(parseSpokenPatient("okay so mera naam hai Ramesh ji", T).fullName).toBe("Ramesh");
    expect(parseSpokenPatient("the name is Shri Mohan Lal", T).fullName).toBe("Mohan Lal");
    expect(parseSpokenPatient("मरीज का नाम दिव्यांशु है", T).fullName).toBe("दिव्यांशु");
  });

  it("reads height in cm or feet, and weight in kg", () => {
    expect(parseSpokenPatient("Ramesh height 170 cm weight 68 kg", T)).toMatchObject({ fullName: "Ramesh", heightCm: 170, weightKg: 68 });
    expect(parseSpokenPatient("Sunita 5 feet 4 inch vajan 55 kilo", T)).toMatchObject({ fullName: "Sunita", heightCm: 163, weightKg: 55 });
    expect(parseSpokenPatient("lambai 5.6 wazan 72.5", T)).toMatchObject({ heightCm: 168, weightKg: 72.5 });
    expect(parseSpokenPatient("कद 160 सेमी वजन 60 किलो", T)).toMatchObject({ heightCm: 160, weightKg: 60 });
  });

  it("knows first and repeat visits", () => {
    expect(parseSpokenPatient("Ramesh first time", T).visitType).toBe("NEW");
    expect(parseSpokenPatient("Ramesh pehli baar aaye hain", T).visitType).toBe("NEW");
    expect(parseSpokenPatient("Sunita second visit", T)).toMatchObject({ fullName: "Sunita", visitType: "REPEAT" });
    expect(parseSpokenPatient("purana patient Mohan dobara aaye", T).visitType).toBe("REPEAT");
    expect(parseSpokenPatient("दूसरी बार आए हैं", T).visitType).toBe("REPEAT");
  });

  it("reads the next follow-up date in many ways", () => {
    expect(parseSpokenPatient("follow up 7 din baad", T).followUpDate).toBe("2026-12-08");
    expect(parseSpokenPatient("follow up after seven days", T).followUpDate).toBe("2026-12-08");
    expect(parseSpokenPatient("agli baar 2 hafte baad", T).followUpDate).toBe("2026-12-15");
    expect(parseSpokenPatient("follow up next week", T).followUpDate).toBe("2026-12-08");
    expect(parseSpokenPatient("follow up 15 december", T).followUpDate).toBe("2026-12-15");
    expect(parseSpokenPatient("follow up date 10 jan", T).followUpDate).toBe("2027-01-10");
    expect(parseSpokenPatient("follow up 20/12", T).followUpDate).toBe("2026-12-20");
    expect(parseSpokenPatient("फॉलो अप 10 दिन बाद", T).followUpDate).toBe("2026-12-11");
  });

  it("joins numbers the speech engine splits, like '100 and 72'", () => {
    expect(parseSpokenPatient("start name Divyanshu Sharma 28 years height 100 and 72 CM first time", T)).toMatchObject({
      fullName: "Divyanshu Sharma",
      ageYears: 28,
      heightCm: 172,
      visitType: "NEW",
    });
    expect(parseSpokenPatient("weight 1 hundred 5 kg", T).weightKg).toBe(105);
  });

  it("does not confuse 'dobara aaye hain' (repeat visit) with the follow-up", () => {
    expect(parseSpokenPatient("Divyanshu 28 male dobara aaye hain follow up 2 din baad save karo", T)).toMatchObject({
      fullName: "Divyanshu",
      visitType: "REPEAT",
      followUpDate: "2026-12-03",
    });
    expect(parseSpokenPatient("Ramesh dobara aana 10 din baad", T).followUpDate).toBe("2026-12-11");
  });

  it("reads one long sentence with every field and does not mix numbers up", () => {
    expect(
      parseSpokenPatient("start naam Ramesh Kumar umar 45 saal male mobile 98765 43210 height 170 cm weight 68 kg second visit follow up 7 din baad save", T),
    ).toEqual({
      fullName: "Ramesh Kumar",
      ageYears: 45,
      gender: "MALE",
      mobile: "9876543210",
      heightCm: 170,
      weightKg: 68,
      visitType: "REPEAT",
      followUpDate: "2026-12-08",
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

describe("Gemini voice answer", () => {
  it("keeps guesses only for fields it filled, maps field names, and reads save", async () => {
    const { sanitizeVoiceResult } = await import("@/server/ai/gemini-patient");
    const r = sanitizeVoiceResult(
      {
        heard: "Sunita ji aayi hain, battis ki hongi, number 98111 22233, save karo",
        fullName: "Sunita",
        age: "32",
        gender: "FEMALE",
        mobile: "9811122233",
        saveRequested: true,
        assumptions: [
          { field: "gender", said: "aayi hain", understood: "FEMALE" },
          { field: "age", said: "battis ki hongi", understood: "32" },
          { field: "heightCm", said: "?", understood: "160" }, // not filled: dropped
          { field: "nonsense", said: "x", understood: "y" }, // unknown: dropped
          { field: "gender", said: "dup", understood: "FEMALE" }, // duplicate: dropped
        ],
      },
      "2026-12-01",
    );
    expect(r.fields).toEqual({ fullName: "Sunita", ageYears: 32, gender: "FEMALE", mobile: "9811122233" });
    expect(r.assumptions).toEqual([
      { field: "gender", said: "aayi hain", understood: "FEMALE" },
      { field: "ageYears", said: "battis ki hongi", understood: "32" },
    ]);
    expect(r.saveRequested).toBe(true);
    expect(r.heard).toContain("Sunita");
  });

  it("survives a broken answer", async () => {
    const { sanitizeVoiceResult } = await import("@/server/ai/gemini-patient");
    expect(sanitizeVoiceResult(null)).toEqual({ fields: {}, heard: "", assumptions: [], saveRequested: false });
    expect(sanitizeVoiceResult({ assumptions: "bad" }).assumptions).toEqual([]);
  });
});
