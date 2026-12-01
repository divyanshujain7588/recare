import { z } from "zod";
import type { SpokenPatient } from "@/lib/voice-patient";
import { addDays, isValidDateKey, toDateKey } from "@/lib/time";

/**
 * Gemini fallback for voice registration: understands free-form Hindi / Hinglish / English speech
 * ("ye Ramesh ji hain, 45 ke aas paas, number nau aath…") and returns the four register fields.
 * Server-side only: the API key never reaches the browser. It only fills the form; staff still save.
 */

const MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
const ENDPOINT = (model: string) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;

const INSTRUCTIONS = `You fill a clinic's patient register from what a receptionist said (English, Hindi or Hinglish, Indian context).
Return only fields that were clearly said. Never guess or invent.
- fullName: the patient's name only (no titles like ji, Mr, Smt), written in English letters in Title Case (transliterate Hindi names, e.g. "रमेश कुमार" -> "Ramesh Kumar").
- age: age in whole years as digits (0-120), also when said in words: Hindi/Hinglish number words count
  (e.g. "paintalis" / "पैंतालीस" = 45, "battis" / "बत्तीस" = 32, "saath" = 60, "forty five" = 45). "45 ke aas paas" -> 45.
  A baby's age in months -> 0.
- gender: MALE, FEMALE or OTHER (purush/mard/aadmi/ladka/male = MALE; mahila/aurat/ladki/female = FEMALE).
- mobile: the Indian mobile number as exactly 10 digits, no +91 or spaces. Convert spoken digits ("nau aath", "double nine").
- heightCm: height in centimetres (convert feet/inches: 5 feet 6 = 168; "lambai/kad").
- weightKg: weight in kilograms ("vajan/wazan/kilo").
- visitType: NEW for first time / pehli baar / new patient; REPEAT for second time / dobara / purana patient / revisit.
- followUpDate: the next follow-up date as YYYY-MM-DD, today or later, worked out from TODAY given below
  ("7 din baad" = today + 7, "2 hafte baad" = today + 14, "next week" = today + 7, "15 December").
Ignore greetings, fillers ("start", "naam", "ki", "mera", "ji") and commands such as "save" or "register karo".`;

// Age as text, in a fixed order: with an INTEGER field the model tended to drop ages said in words.
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    fullName: { type: "STRING" },
    age: { type: "STRING", description: "age in years, digits only" },
    gender: { type: "STRING", enum: ["MALE", "FEMALE", "OTHER"] },
    mobile: { type: "STRING", description: "10-digit Indian mobile number, digits only" },
    heightCm: { type: "STRING", description: "height in cm, digits only" },
    weightKg: { type: "STRING", description: "weight in kg, digits only" },
    visitType: { type: "STRING", enum: ["NEW", "REPEAT"] },
    followUpDate: { type: "STRING", description: "YYYY-MM-DD" },
  },
  propertyOrdering: ["fullName", "age", "gender", "mobile", "heightCm", "weightKg", "visitType", "followUpDate"],
};

const raw = z
  .object({
    fullName: z.string().optional(),
    ageYears: z.number().optional(),
    age: z.union([z.string(), z.number()]).optional(),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
    mobile: z.string().optional(),
    heightCm: z.union([z.string(), z.number()]).optional(),
    weightKg: z.union([z.string(), z.number()]).optional(),
    visitType: z.enum(["NEW", "REPEAT"]).optional(),
    followUpDate: z.string().optional(),
  })
  .partial();

/** Keeps only values that pass the same rules as the register form. Exported for tests. */
export function sanitizeAiPatient(value: unknown, today: string = toDateKey()): SpokenPatient {
  const parsed = raw.safeParse(value);
  if (!parsed.success) return {};
  const v = parsed.data;
  const out: SpokenPatient = {};
  const name = v.fullName?.replace(/\s+/g, " ").trim();
  if (name && name.length >= 2 && name.length <= 120 && !/\d/.test(name)) out.fullName = name;
  const age = v.ageYears ?? (v.age !== undefined && /^\s*\d{1,3}\s*$/.test(String(v.age)) ? Number(v.age) : undefined);
  if (age !== undefined && Number.isInteger(age) && age >= 0 && age <= 120) out.ageYears = age;
  if (v.gender) out.gender = v.gender;
  const mobile = v.mobile?.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  if (mobile && /^[6-9]\d{9}$/.test(mobile)) out.mobile = mobile;
  const num = (x: string | number | undefined) => (x === undefined || x === "" ? NaN : Number(String(x).replace(/[^\d.]/g, "")));
  const h = Math.round(num(v.heightCm));
  if (h >= 30 && h <= 250) out.heightCm = h;
  const w = Math.round(num(v.weightKg) * 10) / 10;
  if (w >= 1 && w <= 300) out.weightKg = w;
  if (v.visitType) out.visitType = v.visitType;
  if (v.followUpDate && isValidDateKey(v.followUpDate) && v.followUpDate >= today && v.followUpDate <= addDays(today, 366)) {
    out.followUpDate = v.followUpDate;
  }
  return out;
}

export async function understandWithGemini(transcript: string, today: string = toDateKey()): Promise<SpokenPatient | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(ENDPOINT(MODEL), {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
        contents: [{ role: "user", parts: [{ text: `TODAY: ${today}\nSaid: ${transcript.slice(0, 500)}` }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, maxOutputTokens: 200 },
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`Gemini voice parse failed: HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    return sanitizeAiPatient(JSON.parse(text), today);
  } catch (err) {
    console.warn("Gemini voice parse failed:", err instanceof Error ? err.name : "error");
    return null;
  } finally {
    clearTimeout(timer);
  }
}
