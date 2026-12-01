/**
 * Turns what the receptionist says into patient fields, e.g.
 *   "Ramesh Kumar, 45 years, male, mobile 98765 43210"
 *   "naam Sunita Devi umar 32 saal mahila number double nine eight ..."
 *   "नाम राहुल वर्मा उम्र 40 साल पुरुष मोबाइल 9988776655"
 * Deterministic keyword rules, no AI. Every field is optional: the form is filled for the user to check
 * before saving, never saved straight from speech.
 */

export type SpokenPatient = {
  fullName?: string;
  mobile?: string;
  ageYears?: number;
  gender?: "MALE" | "FEMALE" | "OTHER";
};

const DEVANAGARI_DIGITS = "०१२३४५६७८९";
const NUMBER_WORDS: Record<string, string> = {
  zero: "0", oh: "0", o: "0", shunya: "0", शून्य: "0",
  one: "1", ek: "1", एक: "1",
  two: "2", do: "2", दो: "2",
  three: "3", teen: "3", तीन: "3",
  four: "4", char: "4", chaar: "4", चार: "4",
  five: "5", paanch: "5", panch: "5", पांच: "5", पाँच: "5",
  six: "6", chhe: "6", chhah: "6", छह: "6", छः: "6",
  seven: "7", saat: "7", सात: "7",
  eight: "8", aath: "8", आठ: "8",
  nine: "9", nau: "9", नौ: "9",
};
const REPEAT: Record<string, number> = { double: 2, triple: 3, डबल: 2, ट्रिपल: 3 };

const MOBILE_KEYS = ["mobile", "phone", "number", "nambar", "contact", "मोबाइल", "फोन", "फ़ोन", "नंबर", "नम्बर"];
const AGE_KEYS = ["age", "umar", "umr", "umra", "उम्र", "आयु"];
const AGE_UNITS = ["years", "year", "yrs", "yr", "saal", "sal", "baras", "varsh", "साल", "वर्ष", "बरस"];
const NAME_KEYS = ["name", "naam", "नाम"];
const GENDER_WORDS: Record<string, SpokenPatient["gender"]> = {
  male: "MALE", man: "MALE", boy: "MALE", gents: "MALE", purush: "MALE", mard: "MALE", aadmi: "MALE", ladka: "MALE",
  पुरुष: "MALE", आदमी: "MALE", मर्द: "MALE", लड़का: "MALE",
  female: "FEMALE", woman: "FEMALE", lady: "FEMALE", girl: "FEMALE", ladies: "FEMALE", mahila: "FEMALE", aurat: "FEMALE", ladki: "FEMALE",
  महिला: "FEMALE", औरत: "FEMALE", लड़की: "FEMALE", स्त्री: "FEMALE",
  other: "OTHER", transgender: "OTHER", अन्य: "OTHER",
};
/** Words that are never part of a name. */
const FILLER = new Set([
  "patient", "new", "register", "add", "the", "is", "my", "his", "her", "and", "with", "of", "mr", "mrs", "ms", "miss",
  "mera", "meri", "uska", "uski", "hai", "ka", "ki", "ke", "aur", "naya", "mareez", "marij",
  "मेरा", "मेरी", "है", "का", "की", "के", "और", "मरीज", "मरीज़", "नया",
  ...NAME_KEYS, ...AGE_KEYS, ...AGE_UNITS, ...MOBILE_KEYS, "old", "gender", "ling", "लिंग",
]);

function normalise(text: string) {
  return text
    .replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)))
    .replace(/[,.;:!?।]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "double nine eight" → "998"; digits pass through; other words end the number. */
function wordsToDigits(words: string[]): string {
  let out = "";
  let repeat = 1;
  for (const raw of words) {
    const w = raw.toLowerCase();
    if (/^\+?\d[\d-]*$/.test(w)) {
      out += w.replace(/\D/g, "").repeat(1);
      repeat = 1;
    } else if (REPEAT[w]) {
      repeat = REPEAT[w];
    } else if (NUMBER_WORDS[w] !== undefined) {
      out += NUMBER_WORDS[w].repeat(repeat);
      repeat = 1;
    } else if (out.length) {
      break;
    }
  }
  return out;
}

function cleanMobile(digits: string): string | undefined {
  const d = digits.replace(/^(91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(d) ? d : undefined;
}

const titleCase = (s: string) => s.replace(/(^|\s)([a-z])/g, (_, sp: string, c: string) => sp + c.toUpperCase());

export function parseSpokenPatient(transcript: string): SpokenPatient {
  const text = normalise(transcript);
  const words = text.split(" ").filter(Boolean);
  const lower = words.map((w) => w.toLowerCase());
  const used = new Set<number>();
  const out: SpokenPatient = {};

  // Mobile: after a keyword (number words allowed there), else any run of 10+ digits.
  const mk = lower.findIndex((w) => MOBILE_KEYS.includes(w));
  if (mk >= 0) {
    let start = mk + 1;
    while (start < lower.length && MOBILE_KEYS.includes(lower[start]!)) start++;
    const digits = wordsToDigits(words.slice(start));
    const m = cleanMobile(digits);
    if (m) {
      out.mobile = m;
      for (let i = mk; i < lower.length; i++) {
        const w = lower[i]!;
        if (i > mk && !MOBILE_KEYS.includes(w) && !/^\+?\d[\d-]*$/.test(w) && NUMBER_WORDS[w] === undefined && !REPEAT[w]) break;
        used.add(i);
      }
    }
  }
  if (!out.mobile) {
    // Digits split by spaces ("98765 43210"): join consecutive numeric words.
    for (let i = 0; i < words.length && !out.mobile; i++) {
      let j = i;
      let digits = "";
      while (j < words.length && /^\+?\d[\d-]*$/.test(words[j]!)) digits += words[j++]!.replace(/\D/g, "");
      const m = digits.length >= 10 ? cleanMobile(digits) : undefined;
      if (m) {
        out.mobile = m;
        for (let k = i; k < j; k++) used.add(k);
      }
    }
  }

  // Age: "age 45", "45 years", "45 saal"; else a lone 1–3 digit number.
  for (let i = 0; i < lower.length && out.ageYears === undefined; i++) {
    if (used.has(i)) continue;
    const n = /^\d{1,3}$/.test(lower[i]!) ? Number(lower[i]) : NaN;
    if (AGE_KEYS.includes(lower[i]!)) {
      let j = i + 1;
      while (j < lower.length && ["is", "hai", "है"].includes(lower[j]!)) j++;
      if (/^\d{1,3}$/.test(lower[j] ?? "")) {
        out.ageYears = Number(lower[j]);
        used.add(i).add(j);
        if (AGE_UNITS.includes(lower[j + 1] ?? "")) used.add(j + 1);
      }
    } else if (!Number.isNaN(n) && AGE_UNITS.includes(lower[i + 1] ?? "")) {
      out.ageYears = n;
      used.add(i).add(i + 1);
    }
  }
  if (out.ageYears === undefined) {
    const i = lower.findIndex((w, k) => !used.has(k) && /^\d{1,3}$/.test(w));
    if (i >= 0) {
      out.ageYears = Number(lower[i]);
      used.add(i);
    }
  }
  if (out.ageYears !== undefined && (out.ageYears < 0 || out.ageYears > 120)) delete out.ageYears;

  // Gender: first gender word.
  const gi = lower.findIndex((w) => GENDER_WORDS[w]);
  if (gi >= 0) {
    out.gender = GENDER_WORDS[lower[gi]!];
    used.add(gi);
  }

  // Name: words after "name/naam/नाम", or the first words of the sentence, up to the first non-name word.
  const nk = lower.findIndex((w) => NAME_KEYS.includes(w));
  const from = nk >= 0 ? nk + 1 : 0;
  const name: string[] = [];
  for (let i = from; i < words.length && name.length < 5; i++) {
    const w = lower[i]!;
    if (used.has(i) || /\d/.test(w) || GENDER_WORDS[w]) {
      if (name.length) break;
      continue;
    }
    if (FILLER.has(w)) {
      if (name.length && (AGE_KEYS.includes(w) || MOBILE_KEYS.includes(w) || AGE_UNITS.includes(w))) break;
      continue;
    }
    name.push(words[i]!);
  }
  if (name.length) out.fullName = titleCase(name.join(" ").toLowerCase());

  return out;
}

const SAVE_WORDS = ["save", "save karo", "register karo", "register", "done", "haan", "ok save", "सेव", "सेव करो", "रजिस्टर करो", "हाँ", "हां"];

/** True when the phrase is (or ends with) a "save it" command, e.g. "save", "haan save karo", "रजिस्टर करो". */
export function isSaveCommand(transcript: string): boolean {
  const t = normalise(transcript).toLowerCase();
  return SAVE_WORDS.some((w) => t === w || t.endsWith(` ${w}`));
}

/** Removes a trailing save command so "Ramesh 45 male 98765 43210 save" still parses cleanly. */
export function stripSaveCommand(transcript: string): string {
  let t = normalise(transcript);
  for (const w of [...SAVE_WORDS].sort((a, b) => b.length - a.length)) {
    if (t.toLowerCase().endsWith(` ${w}`) || t.toLowerCase() === w) {
      t = t.slice(0, t.length - w.length).trim();
      break;
    }
  }
  return t;
}
