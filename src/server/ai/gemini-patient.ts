import { z } from "zod";
import type { SpokenPatient } from "@/lib/voice-patient";
import { addDays, isValidDateKey, toDateKey } from "@/lib/time";

/**
 * Smart voice registration with Gemini. Gemini listens to the recording itself (not only the browser's
 * text, which often mishears Indian names, Hinglish and numbers), fills the register fields, and says
 * where it had to guess, so staff can check those fields. It never saves anything by itself.
 * Server-side only: the API key never reaches the browser.
 */

const TEXT_MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
/** Measured on a real recording: flash-lite heard every field right in ~2.5 s; flash took 3.5–5 s for the same result. */
const VOICE_MODEL = process.env.GEMINI_VOICE_MODEL || "gemini-flash-lite-latest";
/** GEMINI_API_BASE lets tests (or a company proxy) point at another server; normally Google's API. */
const ENDPOINT = (model: string) =>
  `${process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com"}/v1beta/models/${model}:generateContent`;

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;

export const VOICE_FIELDS = ["fullName", "ageYears", "gender", "mobile", "heightCm", "weightKg", "visitType", "followUpDate"] as const;
export type VoiceField = (typeof VOICE_FIELDS)[number];
export type VoiceAssumption = { field: VoiceField; said: string; understood: string };
export type VoiceResult = { fields: SpokenPatient; heard: string; assumptions: VoiceAssumption[]; saveRequested: boolean };

const INSTRUCTIONS = `You are the voice assistant of a small Indian clinic's front desk. A receptionist registers a patient by speaking
(English, Hindi, Hinglish or a mix; any accent; any order; with pauses, fillers and corrections). Fill the patient register.

Fields (return only what was said; never invent a value that was not said):
- fullName: the patient's name only, without titles or fillers (ji, shri, smt, Mr, "naam", "mera", "ki", "start"),
  in English letters, Title Case. Transliterate Hindi names ("रमेश कुमार" -> "Ramesh Kumar"). Keep the spelling Indians usually use.
- age: whole years as digits. Number words count in any language ("paintalis"/"पैंतालीस" = 45, "battis" = 32, "pachees" = 25,
  "forty five" = 45). "45 ke aas paas" -> 45. A baby's age in months -> 0.
- gender: MALE, FEMALE or OTHER. purush/mard/aadmi/ladka/bhai/male = MALE; mahila/aurat/ladki/behen/female = FEMALE.
  You may infer it from clearly gendered words in the sentence ("aayi hain", "beti", "Mrs") but then list it as an assumption.
- mobile: Indian mobile, exactly 10 digits. Convert spoken digits in any language ("nau aath", "double nine", "triple five").
- heightCm: centimetres (5 feet 6 inch = 168; "lambai/kad"). weightKg: kilograms ("vajan/wazan/kilo").
- visitType: NEW (first time / pehli baar / naya) or REPEAT (second time / dobara / purana patient / revisit).
- followUpDate: YYYY-MM-DD, today or later, from TODAY ("7 din baad" = TODAY+7, "2 hafte baad" = +14, "next week" = +7,
  "15 December" = the next 15 Dec).
- saveRequested: true if the speaker asked to save/register at the end ("save", "save karo", "register karo", "सेव करो").
- heard: what was said, written as spoken (Hindi in Devanagari or Hinglish in English letters), without changing meaning.
- assumptions: one entry for EVERY field where you were not fully sure: the audio was unclear, a word sounded like something else,
  a number could be read two ways, you corrected a likely slip, or you inferred it. "said" = what you heard, "understood" = the value
  you filled. Empty list only when everything was clearly spoken.
If the browser's text is given, use it only as a hint: the audio is the truth.

Examples (TODAY = 2026-12-01):
- "start, naam ki Divyanshu hai, pachees saal, ladka, number nau aath saat chhe paanch chaar teen do ek shunya, save"
  -> fullName "Divyanshu", age "25", gender MALE, mobile "9876543210", saveRequested true, assumptions [].
- "Sunita ji aayi hain, battis ki hongi, number 98111 22233, dobara aayi hain, follow up agle hafte"
  -> fullName "Sunita", age "32", gender FEMALE, mobile "9811122233", visitType REPEAT, followUpDate "2026-12-08",
     assumptions [{field "gender", said "aayi hain", understood "FEMALE"}, {field "age", said "battis ki hongi", understood "32"}].
- "Ramesh, 28 years, global, mobile 98765 43210" (audio unclear on one word)
  -> fullName "Ramesh", age "28", gender MALE, mobile "9876543210", assumptions [{field "gender", said "global", understood "MALE"}].`;

// Numbers as text, in a fixed order: with INTEGER fields the model tended to drop values said in words.
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    heard: { type: "STRING" },
    fullName: { type: "STRING" },
    age: { type: "STRING", description: "age in years, digits only" },
    gender: { type: "STRING", enum: ["MALE", "FEMALE", "OTHER"] },
    mobile: { type: "STRING", description: "10-digit Indian mobile number, digits only" },
    heightCm: { type: "STRING", description: "height in cm, digits only" },
    weightKg: { type: "STRING", description: "weight in kg, digits only" },
    visitType: { type: "STRING", enum: ["NEW", "REPEAT"] },
    followUpDate: { type: "STRING", description: "YYYY-MM-DD" },
    saveRequested: { type: "BOOLEAN" },
    assumptions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          field: { type: "STRING", enum: ["fullName", "age", "gender", "mobile", "heightCm", "weightKg", "visitType", "followUpDate"] },
          said: { type: "STRING" },
          understood: { type: "STRING" },
        },
        required: ["field", "said", "understood"],
      },
    },
  },
  required: ["heard", "assumptions", "saveRequested"],
  propertyOrdering: ["heard", "fullName", "age", "gender", "mobile", "heightCm", "weightKg", "visitType", "followUpDate", "saveRequested", "assumptions"],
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

const assumptionSchema = z.object({ field: z.string(), said: z.string().max(200), understood: z.string().max(200) });

/** Gemini's whole answer → safe fields, what it heard, and only the guesses that match a filled field. Exported for tests. */
export function sanitizeVoiceResult(value: unknown, today: string = toDateKey()): VoiceResult {
  const obj = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const fields = sanitizeAiPatient(obj, today);
  const list = z.array(assumptionSchema).safeParse(obj.assumptions);
  const assumptions: VoiceAssumption[] = [];
  for (const a of list.success ? list.data : []) {
    const field = (a.field === "age" ? "ageYears" : a.field) as VoiceField;
    if (!VOICE_FIELDS.includes(field) || fields[field] === undefined) continue;
    if (assumptions.some((x) => x.field === field)) continue;
    assumptions.push({ field, said: a.said.trim(), understood: a.understood.trim() });
  }
  return {
    fields,
    heard: typeof obj.heard === "string" ? obj.heard.slice(0, 600) : "",
    assumptions,
    saveRequested: obj.saveRequested === true,
  };
}

async function callGemini(model: string, parts: unknown[], timeoutMs: number): Promise<unknown | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(ENDPOINT(model), {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, maxOutputTokens: 4096 },
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`Gemini voice failed: HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    return JSON.parse(text);
  } catch (err) {
    console.warn("Gemini voice failed:", err instanceof Error ? err.name : "error");
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Main entry: the recording (preferred) and/or the browser's text. */
export async function understandVoice(input: {
  audioBase64?: string;
  mimeType?: string;
  transcript?: string;
  today?: string;
}): Promise<VoiceResult | null> {
  const today = input.today ?? toDateKey();
  const hint = input.transcript?.trim() ? `\nBrowser's text (may be wrong): ${input.transcript.trim().slice(0, 500)}` : "";
  const parts: unknown[] = [];
  if (input.audioBase64 && input.mimeType) parts.push({ inlineData: { mimeType: input.mimeType, data: input.audioBase64 } });
  parts.push({ text: `TODAY: ${today}${hint}${input.audioBase64 ? "\nFill the register from the recording." : ""}` });
  const answer = await callGemini(input.audioBase64 ? VOICE_MODEL : TEXT_MODEL, parts, input.audioBase64 ? 15000 : 10000);
  return answer ? sanitizeVoiceResult(answer, today) : null;
}

/** Text only (kept for scripts and tests). */
export async function understandWithGemini(transcript: string, today: string = toDateKey()): Promise<SpokenPatient | null> {
  return (await understandVoice({ transcript, today }))?.fields ?? null;
}
