"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isSaveCommand } from "@/lib/voice-patient";

/** Stop after this much silence once something was heard; wait longer for the first words. */
const SILENCE_MS = 3500;
const FIRST_WORDS_MS = 8000;
const MAX_LISTEN_MS = 45_000;

/**
 * Browser speech-to-text (Web Speech API). No paid service and no API key: Chrome and Edge do the recognition
 * themselves (Chrome sends the audio to its own speech service). Needs a secure page (https or localhost)
 * and microphone permission. Firefox does not support it; the mic button is then hidden.
 */

type RecognitionResultList = ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: RecognitionResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone is blocked. Allow the mic for this site in the browser, then try again.",
  "service-not-allowed": "Microphone is blocked. Allow the mic for this site in the browser, then try again.",
  "no-speech": "Didn't hear anything. Tap the mic and speak again.",
  "audio-capture": "No microphone found.",
  network: "Voice needs an internet connection.",
};

export type SpeechSupport = "unknown" | "yes" | "no-browser" | "no-https";
/** Microphone permission as the browser reports it ("prompt" = it will ask when we request it). */
export type MicPermission = "unknown" | "prompt" | "granted" | "denied";

export function useSpeech(onFinal: (text: string) => void) {
  const [support, setSupport] = useState<SpeechSupport>("unknown");
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mic, setMic] = useState<MicPermission>("unknown");
  const rec = useRef<Recognition | null>(null);
  const callback = useRef(onFinal);

  useEffect(() => {
    callback.current = onFinal;
  }, [onFinal]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability, known only after hydration
    setSupport(!recognitionCtor() ? "no-browser" : window.isSecureContext ? "yes" : "no-https");
    // Follow the mic permission so the page can show "Allow microphone" or how to unblock it.
    let status: PermissionStatus | null = null;
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((st) => {
        status = st;
        setMic(st.state as MicPermission);
        st.onchange = () => setMic(st.state as MicPermission);
      })
      .catch(() => setMic("unknown"));
    return () => {
      rec.current?.abort();
      if (status) status.onchange = null;
    };
  }, []);

  /** Shows the browser's own "Allow microphone?" popup. Returns true once allowed. */
  const requestMic = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMic("granted");
      setError(null);
      return true;
    } catch (err) {
      // Say exactly why, so staff (and support) know what to fix.
      const name = err instanceof DOMException ? err.name : "Error";
      const message: Record<string, string> = {
        NotAllowedError:
          "The browser did not allow the mic. Click the lock or mic icon in the address bar, set Microphone to Allow, then tap Speak again. (If no popup appeared, the browser may have hidden it as a small mic icon at the right of the address bar.)",
        NotFoundError: "No microphone found. Connect a mic or headset, then try again.",
        NotReadableError: "The mic is busy in another app (Zoom, Meet, Teams, WhatsApp call). Close it and try again.",
        AbortError: "The mic could not start. Try again.",
        SecurityError: "The mic needs a secure (https) page.",
      };
      if (name === "NotAllowedError" || name === "SecurityError") setMic("denied");
      setError(`${message[name] ?? "The mic could not start. Try again."} [${name}]`);
      return false;
    }
  }, []);

  const start = useCallback((lang: string) => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    rec.current?.abort();
    const r = new Ctor();
    r.lang = lang;
    r.interimResults = true;
    // People pause between name, age and number: keep listening through pauses, and finish after a short
    // silence, when "save" is said, or when the user taps stop. The whole sentence is handled at the end.
    r.continuous = true;
    r.maxAlternatives = 1;
    let heard = "";
    let silence: ReturnType<typeof setTimeout> | undefined;
    const limit = setTimeout(() => r.stop(), MAX_LISTEN_MS);
    const waitForSilence = () => {
      clearTimeout(silence);
      silence = setTimeout(() => r.stop(), heard ? SILENCE_MS : FIRST_WORDS_MS);
    };
    waitForSilence();
    r.onresult = (e) => {
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) heard = `${heard} ${res[0].transcript}`.trim();
        else partial += res[0].transcript;
      }
      setInterim(`${heard} ${partial}`.trim());
      if (isSaveCommand(heard)) r.stop();
      else waitForSilence();
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setMic("denied");
      if (e.error !== "aborted" && !(e.error === "no-speech" && heard)) setError(ERRORS[e.error] ?? "Voice input stopped. Tap the mic to try again.");
    };
    r.onend = () => {
      clearTimeout(silence);
      clearTimeout(limit);
      setListening(false);
      setInterim("");
      if (heard) callback.current(heard);
    };
    rec.current = r;
    setError(null);
    setListening(true);
    try {
      r.start();
    } catch {
      clearTimeout(silence);
      clearTimeout(limit);
      setListening(false);
    }
  }, []);

  const stop = useCallback(() => rec.current?.stop(), []);

  return { support, mic, listening, interim, error, start, stop, requestMic };
}
