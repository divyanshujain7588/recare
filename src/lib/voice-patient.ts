import { addDays, toDateKey } from "@/lib/time";

/**
 * Turns what the receptionist says into register fields, e.g.
 *   "Ramesh Kumar, 45 years, male, mobile 98765 43210, height 170 cm, weight 68 kilo, first time, follow up 7 din baad, save"
 *   "naam Sunita Devi umar 32 saal mahila number double nine eight … dobara aayi hain"
 *   "नाम राहुल वर्मा उम्र 40 साल पुरुष मोबाइल 9988776655 वजन 70 किलो"
 * Deterministic keyword rules, no AI. Every field is optional: the form is filled for the user to check
 * before saving, never saved straight from speech. Filler words ("start", "naam", "mera", "ki", "ji") are dropped.
 */

export type SpokenPatient = {
  fullName?: string;
  mobile?: string;
  ageYears?: number;
  gender?: "MALE" | "FEMALE" | "OTHER";
  heightCm?: number;
  weightKg?: number;
  visitType?: "NEW" | "REPEAT";
  /** "YYYY-MM-DD", today or later */
  followUpDate?: string;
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
/** Small counts said in words, for "seven days", "das din", "do hafte". */
const COUNT_WORDS: Record<string, number> = {
  ...Object.fromEntries(Object.entries(NUMBER_WORDS).map(([w, d]) => [w, Number(d)])),
  ten: 10, das: 10, दस: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, pandrah: 15, पंद्रह: 15,
  twenty: 20, bees: 20, बीस: 20, "twenty one": 21, thirty: 30, tees: 30, तीस: 30, a: 1, an: 1,
};
const REPEAT: Record<string, number> = { double: 2, triple: 3, डबल: 2, ट्रिपल: 3 };

const MOBILE_KEYS = ["mobile", "phone", "number", "nambar", "contact", "मोबाइल", "फोन", "फ़ोन", "नंबर", "नम्बर"];
const AGE_KEYS = ["age", "umar", "umr", "umra", "उम्र", "आयु"];
const AGE_UNITS = ["years", "year", "yrs", "yr", "saal", "sal", "baras", "varsh", "साल", "वर्ष", "बरस"];
const NAME_KEYS = ["name", "naam", "nam", "नाम"];
const GENDER_WORDS: Record<string, SpokenPatient["gender"]> = {
  male: "MALE", man: "MALE", boy: "MALE", gents: "MALE", purush: "MALE", mard: "MALE", aadmi: "MALE", ladka: "MALE",
  पुरुष: "MALE", आदमी: "MALE", मर्द: "MALE", लड़का: "MALE",
  female: "FEMALE", woman: "FEMALE", lady: "FEMALE", girl: "FEMALE", ladies: "FEMALE", mahila: "FEMALE", aurat: "FEMALE", ladki: "FEMALE",
  महिला: "FEMALE", औरत: "FEMALE", लड़की: "FEMALE", स्त्री: "FEMALE",
  other: "OTHER", transgender: "OTHER", अन्य: "OTHER",
};
/** Never part of a name: commands, fillers, titles and joining words (English, Hinglish, Hindi). */
const FILLER = new Set([
  "start", "begin", "shuru", "ok", "okay", "so", "um", "umm", "uh", "hmm", "please", "plz", "haan", "ha", "han", "ji", "jee",
  "patient", "new", "register", "add", "entry", "write", "enter", "likho", "likh", "karo", "kar", "kijiye", "naya", "nayi",
  "the", "a", "an", "is", "are", "was", "my", "his", "her", "their", "this", "and", "with", "of", "for",
  "mr", "mrs", "ms", "miss", "shri", "sri", "shrimati", "smt", "kumari", "master", "baby",
  "mera", "meri", "mere", "iska", "iski", "uska", "uski", "unka", "unki", "inka", "inki", "ye", "yeh", "ha", "hai", "hain", "he", "h",
  "ka", "ki", "ke", "ko", "aur", "mareez", "marij", "rogi", "wala", "wali",
  "मेरा", "मेरी", "मेरे", "इसका", "इसकी", "उसका", "उसकी", "ये", "यह", "है", "हैं", "का", "की", "के", "को", "और", "मरीज", "मरीज़", "पेशेंट", "नया", "जी", "श्री", "श्रीमती",
  ...NAME_KEYS, ...AGE_KEYS, ...AGE_UNITS, ...MOBILE_KEYS, "old", "gender", "ling", "लिंग",
]);
/** Words that end a name once it has started (a field is starting). */
const NAME_STOP = new Set([...AGE_KEYS, ...AGE_UNITS, ...MOBILE_KEYS, ...NAME_KEYS]);

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  जनवरी: 1, फरवरी: 2, मार्च: 3, अप्रैल: 4, मई: 5, जून: 6, जुलाई: 7, अगस्त: 8, सितंबर: 9, अक्टूबर: 10, नवंबर: 11, दिसंबर: 12,
};

function normalise(text: string) {
  return (
    text
      .replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)))
      .replace(/[,;:!?।]/g, " ")
      .replace(/\.(?!\d)/g, " ")
      .replace(/\s+/g, " ")
      // Speech engines write "one hundred and seventy two" as "100 and 72" or "1 hundred 72": join them back.
      .replace(/(?<=^|\s)([1-9])00 (?:and )?(\d{1,2})(?=\s|$)/gi, (_, h: string, n: string) => String(Number(h) * 100 + Number(n)))
      .replace(/(?<=^|\s)([1-9]) hundred (?:and )?(\d{1,2})(?=\s|$)/gi, (_, h: string, n: string) => String(Number(h) * 100 + Number(n)))
      .trim()
  );
}

/** "double nine eight" → "998"; digits pass through; other words end the number. */
function wordsToDigits(words: string[]): string {
  let out = "";
  let repeat = 1;
  for (const raw of words) {
    const w = raw.toLowerCase();
    if (/^\+?\d[\d-]*$/.test(w)) {
      out += w.replace(/\D/g, "");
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
const count = (w: string) => (/^\d{1,3}$/.test(w) ? Number(w) : COUNT_WORDS[w.toLowerCase()]);
/** Marks a recognised span so the name and age rules don't reuse those words. */
const CUT = " ¦ ";

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const COUNT = String.raw`(\d{1,3}|[a-zऀ-ॿ]+)`;
const FU_KEY = String.raw`(?:follow[\s-]?up|followup|next visit|next date|agli baar|agli bar|agla visit|dobara (?:aana|aao|bulao|dikhana)|फॉलो ?अप|फॉलोअप|अगली बार)`;

function feetToCm(feet: number, inches: number) {
  return Math.round(feet * 30.48 + inches * 2.54);
}

/** Height said as cm, or feet (+inches), or "5.6" meaning 5 ft 6 in. */
function heightFrom(value: string, unit?: string, inches?: string): number | undefined {
  const v = Number(value);
  const u = (unit ?? "").toLowerCase();
  let cm: number;
  if (/^(feet|foot|ft|फीट)$/.test(u) || (!u && v <= 8)) {
    const [ft, frac] = value.split(".");
    const inch = inches ? Number(inches) : frac ? Number(frac) : 0;
    cm = feetToCm(Number(ft), inch);
  } else cm = Math.round(v);
  return cm >= 30 && cm <= 250 ? cm : undefined;
}

function nextDateFor(day: number, month: number, today: string): string | undefined {
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return undefined;
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    const key = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const d = new Date(`${key}T00:00:00Z`);
    if (d.getUTCDate() !== day) return undefined;
    if (key >= today) return key;
  }
  return undefined;
}

/** The follow-up date from the words right after "follow up / agli baar", and how many characters they took. */
function followUpFrom(expr: string, today: string): { date: string; used: number } | undefined {
  const e = expr.toLowerCase();
  const take = (m: RegExpMatchArray, date: string | undefined) => (date ? { date, used: m[0].length } : undefined);
  let m = e.match(
    new RegExp(
      String.raw`^(?:after|in|ke)?\s*${COUNT}\s*(din|days?|दिन|hafte|hafta|weeks?|हफ्ते|हफ़्ते|mahine|mahina|months?|महीने)(?:\s*(?:baad|bad|later|after|me|mein|में|बाद))?`,
    ),
  );
  const n = m ? count(m[1]!) : undefined;
  if (m && n !== undefined) {
    const unit = m[2]!;
    const days = /hafte|hafta|week|हफ/.test(unit) ? n * 7 : /mahin|month|महीन/.test(unit) ? n * 30 : n;
    return take(m, days >= 0 && days <= 366 ? addDays(today, days) : undefined);
  }
  if ((m = e.match(/^(next week|agle hafte|agle hafta|अगले हफ्ते|अगले हफ़्ते)/))) return take(m, addDays(today, 7));
  if ((m = e.match(/^(next month|agle mahine|अगले महीने)/))) return take(m, addDays(today, 30));
  if ((m = e.match(/^(tomorrow|kal|कल)(?=\s|$)/))) return take(m, addDays(today, 1));
  if ((m = e.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-zऀ-ॿ]+)/)) && MONTHS[m[2]!]) {
    return take(m, nextDateFor(Number(m[1]), MONTHS[m[2]!]!, today));
  }
  if ((m = e.match(/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?=\s|$)/)) && MONTHS[m[1]!]) {
    return take(m, nextDateFor(Number(m[2]), MONTHS[m[1]!]!, today));
  }
  if ((m = e.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?(?=\s|$)/))) return take(m, nextDateFor(Number(m[1]), Number(m[2]), today));
  return undefined;
}

export function parseSpokenPatient(transcript: string, today: string = toDateKey()): SpokenPatient {
  const out: SpokenPatient = {};
  let text = ` ${normalise(transcript)} `;
  const cut = (re: RegExp, fn: (m: RegExpMatchArray) => boolean) => {
    const m = text.match(re);
    if (m && fn(m)) text = text.replace(m[0], CUT);
  };

  // Follow-up first (it can contain numbers and words like "dobara").
  // Try every "follow up / agli baar …" in the sentence: the first one followed by a date wins.
  for (const fu of text.matchAll(new RegExp(String.raw`(?<=\s)${FU_KEY}\s*(?:date|on|is|hai|ka|ki|के|की|का)?\s*`, "gi"))) {
    if (fu.index === undefined) continue;
    const after = text.slice(fu.index + fu[0].length);
    const found = followUpFrom(after, today);
    if (found) {
      out.followUpDate = found.date;
      text = text.slice(0, fu.index) + CUT + after.slice(found.used);
      break;
    }
  }

  // First time / repeat visit.
  cut(/(?<=\s)(first (?:time|visit)|1st (?:time|visit)|new patient|new case|pehli baar|pahli baar|pehli bar|naya patient|naya mareez|पहली बार|नया मरीज)(?=\s)/i, () => {
    out.visitType = "NEW";
    return true;
  });
  if (!out.visitType) {
    cut(/(?<=\s)(second (?:time|visit)|2nd (?:time|visit)|third time|repeat(?: visit)?|revisit|old patient|old case|purana (?:patient|mareez)|dobara|doosri baar|dusri baar|दूसरी बार|दोबारा|पुराना मरीज)(?=\s)/i, () => {
      out.visitType = "REPEAT";
      return true;
    });
  }

  // Height: "height 170", "170 cm", "5 feet 6 inch", "lambai 5.4".
  cut(new RegExp(String.raw`(?<=\s)(?:height|hight|lambai|lambaai|lambaee|kad|कद|लंबाई|ऊंचाई)\s*(?:is|hai|है)?\s*${NUM}\s*(cm|centimeters?|सेमी|feet|foot|ft|फीट)?(?:\s*(\d{1,2})\s*(?:inch(?:es)?|इंच)?)?`, "i"), (m) => {
    out.heightCm = heightFrom(m[1]!, m[2], m[3]);
    return out.heightCm !== undefined;
  });
  if (out.heightCm === undefined) {
    cut(/(?<=\s)(\d)\s*(feet|foot|ft|फीट)(?:\s*(\d{1,2})\s*(?:inch(?:es)?|इंच)?)?/i, (m) => {
      out.heightCm = heightFrom(m[1]!, m[2], m[3]);
      return out.heightCm !== undefined;
    });
  }
  if (out.heightCm === undefined) {
    cut(new RegExp(String.raw`(?<=\s)${NUM}\s*(cm|centimeters?|सेमी)(?=\s)`, "i"), (m) => {
      out.heightCm = heightFrom(m[1]!, "cm");
      return out.heightCm !== undefined;
    });
  }

  // Weight: "weight 65", "65 kg", "vajan 70 kilo".
  const kg = (v: string) => {
    const n = Math.round(Number(v) * 10) / 10;
    return n >= 1 && n <= 300 ? n : undefined;
  };
  cut(new RegExp(String.raw`(?<=\s)(?:weight|wait|wazan|vajan|wajan|vazan|वजन|वज़न)\s*(?:is|hai|है)?\s*${NUM}\s*(?:kg|kgs|kilo(?:grams?|s)?|किलो)?`, "i"), (m) => {
    out.weightKg = kg(m[1]!);
    return out.weightKg !== undefined;
  });
  if (out.weightKg === undefined) {
    cut(new RegExp(String.raw`(?<=\s)${NUM}\s*(?:kg|kgs|kilo(?:grams?|s)?|किलो)(?=\s)`, "i"), (m) => {
      out.weightKg = kg(m[1]!);
      return out.weightKg !== undefined;
    });
  }

  // The rest is word by word: mobile, age, gender, name.
  const words = text.split(" ").filter(Boolean);
  const lower = words.map((w) => w.toLowerCase());
  const used = new Set<number>();

  const mk = lower.findIndex((w) => MOBILE_KEYS.includes(w));
  if (mk >= 0) {
    let start = mk + 1;
    while (start < lower.length && MOBILE_KEYS.includes(lower[start]!)) start++;
    const m = cleanMobile(wordsToDigits(words.slice(start)));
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

  const gi = lower.findIndex((w) => GENDER_WORDS[w]);
  if (gi >= 0) {
    out.gender = GENDER_WORDS[lower[gi]!];
    used.add(gi);
  }

  // Name: after "name/naam/नाम" if said, else from the start. Fillers before the name are skipped;
  // once the name has started, any filler, number, field word or recognised span ends it.
  const nk = lower.findIndex((w) => NAME_KEYS.includes(w));
  const name: string[] = [];
  const collect = (from: number) => {
    for (let i = from; i < words.length && name.length < 5; i++) {
      const w = lower[i]!;
      const ends = used.has(i) || w === "¦" || /\d/.test(w) || GENDER_WORDS[w] !== undefined || FILLER.has(w) || NAME_STOP.has(w);
      if (ends) {
        if (name.length) break;
        continue;
      }
      name.push(words[i]!);
    }
  };
  if (nk >= 0) collect(nk + 1);
  if (!name.length) collect(0);
  if (name.length) out.fullName = titleCase(name.join(" ").toLowerCase());

  return out;
}

const SAVE_WORDS = ["save", "save karo", "save kar do", "register karo", "register", "done", "haan save", "ok save", "सेव", "सेव करो", "रजिस्टर करो"];
/** Only when said on their own (an answer to "save?"), never at the end of a sentence. */
const SAVE_ALONE = ["haan", "han", "yes", "ok", "okay", "हाँ", "हां"];

/** True when the phrase ends with a "save it" command, e.g. "… save", "save karo", "रजिस्टर करो". */
export function isSaveCommand(transcript: string): boolean {
  const t = normalise(transcript).toLowerCase();
  return SAVE_ALONE.includes(t) || SAVE_WORDS.some((w) => t === w || t.endsWith(` ${w}`));
}

/** Removes a trailing save command so "Ramesh 45 male 98765 43210 save" still parses cleanly. */
export function stripSaveCommand(transcript: string): string {
  const t = normalise(transcript);
  for (const w of [...SAVE_WORDS].sort((a, b) => b.length - a.length)) {
    const lower = t.toLowerCase();
    if (lower === w || SAVE_ALONE.includes(lower)) return "";
    if (lower.endsWith(` ${w}`)) return t.slice(0, t.length - w.length).trim();
  }
  return t;
}
