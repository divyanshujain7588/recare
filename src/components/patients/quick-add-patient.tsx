"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarPlus, CheckCircle2, ListPlus, Loader2, Mic, MicOff, Plus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { createPatientAction, searchPatientsAction, understandVoiceAction } from "@/server/actions/clinic";
import { isSaveCommand, parseSpokenPatient, stripSaveCommand } from "@/lib/voice-patient";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addDays, toDateKey } from "@/lib/time";
import { useSpeech, type VoiceCapture } from "./use-speech";

type Gender = "MALE" | "FEMALE" | "OTHER";
type VisitType = "NEW" | "REPEAT";
type Values = {
  fullName: string;
  mobile: string;
  ageYears: string;
  gender: Gender | "";
  heightCm: string;
  weightKg: string;
  visitType: VisitType;
  nextFollowUpDate: string;
};
const EMPTY: Values = { fullName: "", mobile: "", ageYears: "", gender: "", heightCm: "", weightKg: "", visitType: "NEW", nextFollowUpDate: "" };
type Guess = { said: string; understood: string };
type Guesses = Partial<Record<keyof Values, Guess>>;
const FORM_KEYS = ["fullName", "mobile", "ageYears", "gender", "heightCm", "weightKg", "visitType", "nextFollowUpDate"] as const;
const FIELD_LABEL: Record<keyof Values, string> = {
  fullName: "Name",
  mobile: "Mobile",
  ageYears: "Age",
  gender: "Gender",
  heightCm: "Height (cm)",
  weightKg: "Weight (kg)",
  visitType: "Visit",
  nextFollowUpDate: "Next follow-up",
};
const FOLLOW_UP_CHIPS = [
  { label: "+7 days", days: 7 },
  { label: "+15 days", days: 15 },
  { label: "+1 month", days: 30 },
];
const GENDER_LABEL = { MALE: "Male", FEMALE: "Female", OTHER: "Other" } as const;

const LANGS = [
  {
    id: "en-IN",
    label: "English",
    example: "“Ramesh Kumar, 45 years, male, mobile 98765 43210, weight 68 kilo, first time, follow up 7 din baad, save”",
  },
  { id: "hi-IN", label: "हिंदी", example: "“नाम रमेश कुमार, उम्र 45 साल, पुरुष, मोबाइल 98765 43210, वजन 68 किलो, पहली बार, सेव करो”" },
] as const;
const LANG_KEY = "recare.voiceLang";

const missingOf = (v: Values) =>
  [!v.fullName.trim() && "name", !v.mobile.trim() && "mobile", !v.ageYears && "age", !v.gender && "gender"].filter(Boolean) as string[];

const titleCase = (s: string) => s.replace(/\s+/g, " ").trim().replace(/(^|\s)([a-z])/g, (_, sp: string, c: string) => sp + c.toUpperCase());

/**
 * One-line registration, like writing a row in the register book, or the whole thing by voice:
 * "Ramesh Kumar, 45 years, male, mobile 98765 43210, save". Patient ID is automatic, WhatsApp is on.
 * After saving, the next step (check in now / book) is one tap.
 */
export function QuickAddPatient({
  canCheckIn = true,
  canBook = true,
  aiVoice = false,
}: {
  canCheckIn?: boolean;
  canBook?: boolean;
  /** Smart voice: Gemini helps when the keyword rules can't fill every field. */
  aiVoice?: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const nameRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState<{ id: string; fullName: string; patientCode: string } | null>(null);
  const [sameMobile, setSameMobile] = useState<{ id: string; fullName: string; patientCode: string }[]>([]);
  const [lang, setLang] = useState<(typeof LANGS)[number]["id"]>("en-IN");
  const [heard, setHeard] = useState<string | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const relistened = useRef(false);
  const [thinking, setThinking] = useState(false);
  // Fields Gemini filled by guessing: highlighted until staff check or edit them.
  const [guesses, setGuesses] = useState<Guesses>({});
  const startRef = useRef<(() => void) | null>(null);
  const current = useRef(v);
  useEffect(() => {
    current.current = v;
  }, [v]);

  // Opened from the phone "+" menu (?add=1): jump straight to the name field.
  useEffect(() => {
    if (params.get("add") === "1") nameRef.current?.focus();
  }, [params]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LANG_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore a per-device preference after hydration
      if (saved === "hi-IN" || saved === "en-IN") setLang(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // Family members often share a number: show who already uses it (a warning, not a block).
  const digits = v.mobile.replace(/\D/g, "").slice(-10);
  useEffect(() => {
    if (!/^[6-9]\d{9}$/.test(digits)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale matches when the number changes
      setSameMobile([]);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      const res = await searchPatientsAction(digits);
      if (live && res.ok) setSameMobile(res.data.filter((p) => p.mobile === digits));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [digits]);

  const save = useCallback(
    (values: Values) => {
      const local: Record<string, string> = {};
      if (!values.gender) local.gender = "Pick M, F or O";
      if (values.ageYears === "") local.ageYears = "Age";
      startTransition(async () => {
        const res = await createPatientAction({
          fullName: titleCase(values.fullName),
          mobile: values.mobile,
          gender: values.gender || undefined,
          ageMode: "age",
          ageYears: values.ageYears === "" ? undefined : Number(values.ageYears),
          whatsappConsent: true,
          heightCm: values.heightCm,
          weightKg: values.weightKg,
          visitType: values.visitType,
          nextFollowUpDate: values.nextFollowUpDate,
        });
        if (!res.ok) {
          setErrors({ ...local, ...(res.fieldErrors ?? {}) });
          toast.error(res.error);
          return;
        }
        toast.success(`${res.data.fullName} added`, { description: `Patient ID ${res.data.patientCode}` });
        setAdded(res.data);
        setV(EMPTY);
        setErrors({});
        setHeard(null);
        setVoiceNote(null);
        setGuesses({});
        router.refresh();
      });
    },
    [router],
  );

  // What to do once the fields are as complete as we can get them.
  const settle = useCallback(
    (next: Values, wantsSave: boolean, guessed: Guesses = {}) => {
      const missing = missingOf(next);
      current.current = next;
      setV(next);
      setGuesses(guessed);
      if (Object.keys(guessed).length) {
        // A guess is never saved by itself: staff check the orange fields first.
        setVoiceNote(
          missing.length
            ? `Please check the orange fields. Still need: ${missing.join(", ")}.`
            : "Please check the orange fields, edit if wrong, then tap Add patient.",
        );
      } else if (wantsSave && !missing.length) {
        setVoiceNote(null);
        save(next);
      } else if (missing.length) {
        setVoiceNote(`Still need: ${missing.join(", ")}. Tap the mic and say ${missing.length === 1 ? "it" : "them"}.`);
      } else {
        setVoiceNote("All filled. Check, then say “save” or tap Add patient.");
        // Hands-free: listen once more for "save".
        if (!relistened.current) {
          relistened.current = true;
          setTimeout(() => startRef.current?.(), 250);
        }
      }
    },
    [save],
  );

  const onSpeech = useCallback(
    async ({ text, audio }: VoiceCapture) => {
      const wantsSave = isSaveCommand(text);
      const spoken = stripSaveCommand(text);
      const parsed = spoken ? parseSpokenPatient(spoken) : {};
      const prev = current.current;
      const fromRules: Values = {
        fullName: parsed.fullName ?? prev.fullName,
        mobile: parsed.mobile ?? prev.mobile,
        ageYears: parsed.ageYears !== undefined ? String(parsed.ageYears) : prev.ageYears,
        gender: parsed.gender ?? prev.gender,
        heightCm: parsed.heightCm !== undefined ? String(parsed.heightCm) : prev.heightCm,
        weightKg: parsed.weightKg !== undefined ? String(parsed.weightKg) : prev.weightKg,
        visitType: parsed.visitType ?? prev.visitType,
        nextFollowUpDate: parsed.followUpDate ?? prev.nextFollowUpDate,
      };
      setHeard(text || null);
      setAdded(null);
      setErrors({});

      if (!aiVoice) {
        current.current = fromRules;
        setV(fromRules);
        return settle(fromRules, wantsSave);
      }

      // Smart voice: Gemini listens to the recording itself (the browser's text is only a hint).
      if (text) {
        current.current = fromRules;
        setV(fromRules);
      }
      setThinking(true);
      setVoiceNote("Understanding…");
      const res = await understandVoiceAction({ audio: audio?.base64, mimeType: audio?.mimeType, transcript: text || undefined });
      setThinking(false);
      if (!res.ok || !res.data) {
        // Gemini not reachable: keep what the keyword rules found and ask staff to check.
        const guessed: Guesses = {};
        if (text) for (const k of FORM_KEYS) if (fromRules[k] && fromRules[k] !== prev[k]) guessed[k] = { said: text, understood: String(fromRules[k]) };
        if (!text) {
          setVoiceNote(res.ok ? "Couldn't understand that. Please speak again or type." : res.error);
          return;
        }
        return settle(fromRules, false, guessed);
      }
      const g = res.data;
      const f = g.fields;
      const latest = current.current;
      const next: Values = {
        fullName: f.fullName ?? latest.fullName,
        mobile: f.mobile ?? latest.mobile,
        ageYears: f.ageYears !== undefined ? String(f.ageYears) : latest.ageYears,
        gender: f.gender ?? latest.gender,
        heightCm: f.heightCm !== undefined ? String(f.heightCm) : latest.heightCm,
        weightKg: f.weightKg !== undefined ? String(f.weightKg) : latest.weightKg,
        visitType: f.visitType ?? latest.visitType,
        nextFollowUpDate: f.followUpDate ?? latest.nextFollowUpDate,
      };
      const guessed: Guesses = {};
      for (const a of g.assumptions) {
        const key = a.field === "followUpDate" ? "nextFollowUpDate" : a.field;
        guessed[key] = { said: a.said, understood: a.understood };
      }
      if (g.heard) setHeard(g.heard);
      settle(next, wantsSave || g.saveRequested, guessed);
    },
    [aiVoice, settle],
  );

  const speech = useSpeech(onSpeech);
  useEffect(() => {
    startRef.current = () => void speech.start(lang, aiVoice);
  }, [speech, lang, aiVoice]);
  const micAvailable = speech.support === "yes" || (speech.support === "record-only" && aiVoice);

  const set = (k: keyof Values, value: string) => {
    setV((s) => ({ ...s, [k]: value }));
    setErrors((e) => ({ ...e, [k]: "" }));
    setAdded(null);
    // Editing a guessed field means staff have checked it.
    setGuesses((g) => {
      if (!g[k]) return g;
      const rest = { ...g };
      delete rest[k];
      return rest;
    });
  };

  const toggleMic = async () => {
    if (speech.listening) return speech.stop();
    relistened.current = false;
    setVoiceNote(null);
    // First time: the browser shows its own "Allow microphone?" popup.
    if (speech.mic !== "granted" && !(await speech.requestMic())) return;
    setGuesses({});
    void speech.start(lang, aiVoice);
  };

  const [copied, setCopied] = useState(false);
  const copyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
    } catch {
      /* clipboard blocked on http: the address is shown on screen */
    }
  };

  const chooseLang = (id: (typeof LANGS)[number]["id"]) => {
    setLang(id);
    try {
      window.localStorage.setItem(LANG_KEY, id);
    } catch {
      /* ignore */
    }
  };

  const field = (k: string) =>
    cn(
      guesses[k as keyof Values] && "border-amber-400 bg-amber-50 ring-2 ring-amber-200",
      errors[k] && "border-destructive focus-visible:ring-destructive/30",
    );
  const example = LANGS.find((l) => l.id === lang)!.example;

  return (
    <div className="space-y-3">
      {micAvailable ? (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3 sm:flex-row sm:items-center">
          <Button
            type="button"
            onClick={toggleMic}
            disabled={thinking}
            variant={speech.listening ? "destructive" : "secondary"}
            className={cn("h-11 gap-2 sm:h-9", speech.listening && "animate-pulse")}
            aria-pressed={speech.listening}
          >
            {thinking ? <Loader2 className="animate-spin" /> : speech.listening ? <MicOff /> : <Mic />}
            {thinking ? "Understanding…" : speech.listening ? "Listening… tap to stop" : "Speak to register"}
          </Button>
          <div className="flex items-center gap-1 self-start sm:self-auto" role="group" aria-label="Voice language">
            {LANGS.map((l) => (
              <Button key={l.id} type="button" size="sm" variant={lang === l.id ? "default" : "ghost"} aria-pressed={lang === l.id} onClick={() => chooseLang(l.id)}>
                {l.label}
              </Button>
            ))}
          </div>
          <p className="min-w-0 text-xs text-muted-foreground sm:flex-1">
            {speech.interim ? <span className="text-foreground italic">{speech.interim}…</span> : <>Say: {example}</>}
          </p>
        </div>
      ) : speech.support === "no-https" ? (
        <div className="rounded-lg border border-dashed p-3 text-xs">
          <p className="flex items-center gap-2 text-sm font-medium">
            <MicOff className="size-4" /> Microphone needs a secure page
          </p>
          <p className="mt-1 text-muted-foreground">
            Browsers allow the mic only on https pages. On the live site it works by itself. To test on this phone now (Chrome):
          </p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-muted-foreground">
            <li>
              Open <code className="rounded bg-muted px-1">chrome://flags/#unsafely-treat-insecure-origin-as-secure</code>
            </li>
            <li>
              Set it to <strong>Enabled</strong> and type{" "}
              <button type="button" onClick={copyOrigin} className="rounded bg-muted px-1 font-mono underline">
                {typeof window === "undefined" ? "" : window.location.origin}
              </button>{" "}
              in the box{copied ? " (copied)" : ""}
            </li>
            <li>Tap Relaunch, come back here and tap the mic. Chrome will ask; tap Allow.</li>
          </ol>
        </div>
      ) : null}

      {speech.support === "yes" && speech.mic === "denied" && !speech.error ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-medium">Microphone is blocked for this site</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4">
            <li>Tap the lock / settings icon at the left of the address bar.</li>
            <li>Open Permissions (or Site settings) and set Microphone to Allow.</li>
            <li>Refresh this page, then tap Speak to register.</li>
          </ol>
        </div>
      ) : speech.support === "yes" && speech.mic !== "granted" && !speech.listening ? (
        <p className="text-xs text-muted-foreground">The first time, the browser asks to use the microphone. Tap Allow.</p>
      ) : null}

      {heard || voiceNote || speech.error ? (
        <div className="flex items-start gap-2 rounded-md bg-muted/60 px-3 py-2 text-xs">
          <div className="min-w-0 flex-1 space-y-0.5">
            {heard ? (
              <p>
                <span className="text-muted-foreground">Heard: </span>“{heard}”
              </p>
            ) : null}
            {voiceNote ? <p className="font-medium">{voiceNote}</p> : null}
            {speech.error ? <p className="text-destructive">{speech.error}</p> : null}
          </div>
          <button type="button" onClick={() => { setHeard(null); setVoiceNote(null); }} aria-label="Dismiss" className="text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(v);
        }}
        noValidate
        className="space-y-2"
        aria-label="Quick add patient"
      >
       <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_5rem_auto_auto] sm:items-start">
        <div className="col-span-2 sm:col-span-1">
          <Input
            ref={nameRef}
            value={v.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            onBlur={() => v.fullName && set("fullName", titleCase(v.fullName))}
            placeholder="Patient name"
            aria-label="Patient name"
            className={field("fullName")}
            autoComplete="off"
            autoCapitalize="words"
          />
          {errors.fullName ? <p className="mt-1 text-xs text-destructive">{errors.fullName}</p> : null}
        </div>
        <div className="col-span-2 sm:col-span-1">
          <Input
            value={v.mobile}
            onChange={(e) => set("mobile", e.target.value.replace(/[^\d+\s-]/g, ""))}
            placeholder="Mobile (10 digits)"
            aria-label="Mobile"
            type="tel"
            inputMode="numeric"
            maxLength={14}
            className={field("mobile")}
            autoComplete="off"
          />
          {errors.mobile ? <p className="mt-1 text-xs text-destructive">{errors.mobile}</p> : null}
        </div>
        <div>
          <Input
            value={v.ageYears}
            onChange={(e) => set("ageYears", e.target.value.replace(/\D/g, "").slice(0, 3))}
            placeholder="Age"
            aria-label="Age in years"
            inputMode="numeric"
            className={field("ageYears")}
          />
        </div>
        <div className="flex gap-1" role="group" aria-label="Gender">
          {(["MALE", "FEMALE", "OTHER"] as const).map((g) => (
            <Button
              key={g}
              type="button"
              variant={v.gender === g ? "default" : "outline"}
              className={cn(
                "w-10 flex-1 px-0 sm:flex-none",
                errors.gender && v.gender !== g && "border-destructive",
                guesses.gender && v.gender === g && "ring-2 ring-amber-300 ring-offset-1",
              )}
              aria-pressed={v.gender === g}
              aria-label={GENDER_LABEL[g]}
              onClick={() => set("gender", g)}
            >
              {g[0]}
            </Button>
          ))}
        </div>
        {/* Laptop: at the end of the first line. Phone: at the bottom, after the optional fields. */}
        <Button type="submit" disabled={pending} className="hidden h-9 sm:inline-flex">
          {pending ? <Loader2 className="animate-spin" /> : <Plus />}
          Add patient
        </Button>
       </div>

        {/* Optional: height, weight, first or repeat visit, next follow-up (WhatsApp reminder 2 days before). */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[6rem_6rem_auto_minmax(0,1fr)] sm:items-center">
          <div>
            <Input
              value={v.heightCm}
              onChange={(e) => set("heightCm", e.target.value.replace(/[^\d.]/g, "").slice(0, 5))}
              placeholder="Height cm"
              aria-label="Height in cm"
              inputMode="decimal"
              className={field("heightCm")}
            />
          </div>
          <div>
            <Input
              value={v.weightKg}
              onChange={(e) => set("weightKg", e.target.value.replace(/[^\d.]/g, "").slice(0, 5))}
              placeholder="Weight kg"
              aria-label="Weight in kg"
              inputMode="decimal"
              className={field("weightKg")}
            />
          </div>
          <div className="col-span-2 flex gap-1 sm:col-span-1" role="group" aria-label="Visit">
            {(
              [
                ["NEW", "First visit"],
                ["REPEAT", "Repeat visit"],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={v.visitType === id ? "default" : "outline"}
                aria-pressed={v.visitType === id}
                className={cn("h-9 flex-1 sm:flex-none", guesses.visitType && v.visitType === id && "ring-2 ring-amber-300 ring-offset-1")}
                onClick={() => set("visitType", id)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-1 sm:col-span-1">
            <label className="flex min-w-0 basis-full items-center gap-2 text-xs text-muted-foreground sm:basis-auto sm:flex-1">
              <span className="shrink-0">Next follow-up</span>
              <Input
                type="date"
                value={v.nextFollowUpDate}
                min={toDateKey()}
                onChange={(e) => set("nextFollowUpDate", e.target.value)}
                aria-label="Next follow-up date"
                className={cn("h-9 min-w-0 flex-1", field("nextFollowUpDate"))}
              />
            </label>
            {FOLLOW_UP_CHIPS.map((c) => (
              <Button key={c.days} type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => set("nextFollowUpDate", addDays(toDateKey(), c.days))}>
                {c.label}
              </Button>
            ))}
          </div>
        </div>
        {errors.heightCm || errors.weightKg || errors.nextFollowUpDate ? (
          <p className="text-xs text-destructive">{errors.heightCm || errors.weightKg || errors.nextFollowUpDate}</p>
        ) : null}
        <Button type="submit" disabled={pending} className="h-11 w-full sm:hidden">
          {pending ? <Loader2 className="animate-spin" /> : <Plus />}
          Add patient
        </Button>
      </form>

      {Object.keys(guesses).length ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950" role="alert">
          <p className="text-sm font-medium">Please check: Smart voice guessed these</p>
          <ul className="mt-1 space-y-0.5">
            {(Object.entries(guesses) as [keyof Values, Guess][]).map(([k, g]) => (
              <li key={k}>
                <strong>{FIELD_LABEL[k]}:</strong> filled “{g.understood}” (heard “{g.said}”)
              </li>
            ))}
          </ul>
          <p className="mt-1">If this is not right, please edit it. The orange fields clear once you change them.</p>
        </div>
      ) : null}

      {sameMobile.length ? (
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <Users className="mt-0.5 size-3.5 shrink-0" />
          <p>
            This number is already used by{" "}
            {sameMobile.map((p, i) => (
              <span key={p.id}>
                {i ? ", " : ""}
                <Link href={`/clinic/patients/${p.id}`} className="font-medium underline">
                  {p.fullName}
                </Link>{" "}
                ({p.patientCode})
              </span>
            ))}
            . Family members can share a number; add only if this is a different person.
          </p>
        </div>
      ) : null}

      {added ? (
        <div className="flex flex-col gap-2 rounded-lg border border-green-200 bg-green-50 p-3 sm:flex-row sm:items-center" role="status">
          <p className="flex min-w-0 items-center gap-2 text-sm text-green-900 sm:flex-1">
            <CheckCircle2 className="size-4 shrink-0" />
            <span className="truncate">
              <strong>{added.fullName}</strong> added · {added.patientCode}
            </span>
          </p>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {canCheckIn ? (
              <Button asChild size="sm">
                <Link href={`/clinic/queue?walkin=1&patientId=${added.id}`}>
                  <ListPlus /> Check in now
                </Link>
              </Button>
            ) : null}
            {canBook ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/clinic/appointments?new=1&patientId=${added.id}`}>
                  <CalendarPlus /> Book
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
