"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isSaveCommand } from "@/lib/voice-patient";

/** Stop after this much silence once something was heard; wait longer for the first words. */
const SILENCE_MS = 5000;
const FIRST_WORDS_MS = 8000;
const MAX_LISTEN_MS = 40_000;
/** Chrome sometimes ends a session mid-sentence; restart it at most this many times per tap. */
const MAX_RESTARTS = 5;
/** Recording quality for Smart voice: speech only, small upload (~4 KB a second). */
const AUDIO_BITS_PER_SECOND = 32_000;
/** Loudness (0–1 RMS) that counts as speech when there is no browser speech-to-text to tell us. */
const SPEECH_LEVEL = 0.02;

/**
 * Voice input for registration.
 * - Live text: the browser's speech-to-text (Chrome / Edge; no API key, Chrome uses its own speech service).
 * - Smart voice (when on): the same words are also recorded, so Gemini can listen to the real audio.
 *   Browsers without speech-to-text (Firefox, iPhone Safari) still record, and Gemini does all the understanding.
 * Needs a secure page (https or localhost) and microphone permission.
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

const canRecordAudio = () =>
  typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

function recorderMime(): string | undefined {
  for (const t of ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return undefined;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone is blocked. Allow the mic for this site in the browser, then try again.",
  "service-not-allowed": "Microphone is blocked. Allow the mic for this site in the browser, then try again.",
  "no-speech": "Didn't hear anything. Tap the mic and speak again.",
  "audio-capture": "No microphone found.",
  network: "Voice needs an internet connection.",
};

/** "yes": live text; "record-only": no speech-to-text in this browser, but Smart voice can use the recording. */
export type SpeechSupport = "unknown" | "yes" | "record-only" | "no-browser" | "no-https";
/** Microphone permission as the browser reports it ("prompt" = it will ask when we request it). */
export type MicPermission = "unknown" | "prompt" | "granted" | "denied";
export type VoiceCapture = { text: string; audio: { base64: string; mimeType: string } | null };

export function useSpeech(onFinal: (capture: VoiceCapture) => void) {
  const [support, setSupport] = useState<SpeechSupport>("unknown");
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mic, setMic] = useState<MicPermission>("unknown");
  const callback = useRef(onFinal);
  // Set when WE decide to finish (silence, "save", tap, time limit). If Chrome ends a session by itself
  // in the middle of a sentence, listening restarts and keeps what was already heard.
  const finishing = useRef<() => void>(() => {});
  const cancelling = useRef<() => void>(() => {});

  useEffect(() => {
    callback.current = onFinal;
  }, [onFinal]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability, known only after hydration
    setSupport(!window.isSecureContext ? "no-https" : recognitionCtor() ? "yes" : canRecordAudio() ? "record-only" : "no-browser");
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
      cancelling.current();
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

  /**
   * Starts listening. With `record`, the audio is recorded too (Smart voice). People pause between name, age and
   * number: listening continues through pauses and finishes after a short silence, on "save", or on a tap.
   */
  const start = useCallback(async (lang: string, record: boolean) => {
    const Ctor = recognitionCtor();
    const recording = record && canRecordAudio();
    if (!Ctor && !recording) return;
    cancelling.current();

    let heard = "";
    // Words still being recognised when a session ends are kept, so the end of a sentence is never lost.
    let pending = "";
    let done = false;
    let ended = false;
    let fatal = false;
    let cancelled = false;
    let restarts = 0;
    let srRunning = false;
    let current: Recognition | null = null;
    let silence: ReturnType<typeof setTimeout> | undefined;
    let levelTimer: ReturnType<typeof setInterval> | undefined;
    let stream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    let audioCtx: AudioContext | null = null;
    let recorderDone = !recording;
    const chunks: Blob[] = [];
    const startedAt = performance.now();

    const cleanup = () => {
      clearTimeout(silence);
      clearTimeout(limit);
      clearInterval(levelTimer);
      stream?.getTracks().forEach((t) => t.stop());
      void audioCtx?.close().catch(() => {});
    };
    const maybeEnd = async () => {
      if (ended || !done || srRunning || !recorderDone) return;
      ended = true;
      cleanup();
      setListening(false);
      setInterim("");
      if (cancelled) return;
      const text = `${heard} ${pending}`.trim();
      let audio: VoiceCapture["audio"] = null;
      if (recorder && chunks.length) {
        const blob = new Blob(chunks, { type: recorder.mimeType });
        if (blob.size > 1500) audio = { base64: await blobToBase64(blob), mimeType: recorder.mimeType.split(";")[0]! };
      }
      if (text || audio) callback.current({ text, audio });
    };
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(silence);
      clearInterval(levelTimer);
      try {
        current?.stop();
      } catch {
        srRunning = false;
      }
      if (recorder && recorder.state !== "inactive") recorder.stop();
      void maybeEnd();
    };
    finishing.current = finish;
    cancelling.current = () => {
      cancelled = true;
      finish();
    };
    const limit = setTimeout(finish, MAX_LISTEN_MS);
    const waitForSilence = () => {
      clearTimeout(silence);
      silence = setTimeout(finish, heard || pending ? SILENCE_MS : FIRST_WORDS_MS);
    };

    // 1. Recording (Smart voice).
    if (recording) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        const mimeType = recorderMime();
        recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: AUDIO_BITS_PER_SECOND });
        recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        recorder.onstop = () => {
          recorderDone = true;
          void maybeEnd();
        };
        recorder.start(1000);
        // Loudness tells us someone is still talking even when the live text lags or pauses, so the
        // recording never stops mid-sentence. Without browser speech-to-text it is the only signal.
        audioCtx = new AudioContext();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        audioCtx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        let spoke = false;
        let lastSound = performance.now();
        levelTimer = setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          const rms = Math.sqrt(buf.reduce((sum, x) => sum + x * x, 0) / buf.length);
          const now = performance.now();
          if (rms > SPEECH_LEVEL) {
            spoke = true;
            lastSound = now;
            if (Ctor) waitForSilence(); // still talking: push the live-text silence timer back
          }
          if (!Ctor && ((spoke && now - lastSound > SILENCE_MS) || (!spoke && now - startedAt > FIRST_WORDS_MS))) finish();
        }, 200);
      } catch {
        recorder = null;
        recorderDone = true;
        if (!Ctor) {
          setError("The mic could not start. Try again.");
          done = true;
          void maybeEnd();
          return;
        }
      }
    }

    // 2. Live text (browser speech-to-text), when the browser has it.
    const session = () => {
      const r = new Ctor!();
      r.lang = lang;
      r.interimResults = true;
      r.continuous = true;
      r.maxAlternatives = 1;
      r.onresult = (e) => {
        let partial = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i]!;
          if (res.isFinal) heard = `${heard} ${res[0].transcript}`.trim();
          else partial += res[0].transcript;
        }
        pending = partial;
        setInterim(`${heard} ${partial}`.trim());
        if (isSaveCommand(heard)) finish();
        else waitForSilence();
      };
      r.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") fatal = true;
        if (e.error === "not-allowed" || e.error === "service-not-allowed") setMic("denied");
        // With a recording, Gemini can still understand: don't alarm staff about the live text.
        if (recording) return;
        if (e.error !== "aborted" && e.error !== "no-speech") setError(ERRORS[e.error] ?? "Voice input stopped. Tap the mic to try again.");
        if (e.error === "no-speech" && !heard && !pending) setError(ERRORS["no-speech"]!);
      };
      r.onend = () => {
        srRunning = false;
        // Chrome stopped by itself: carry the half-heard words over and listen again.
        if (!done && !fatal && restarts < MAX_RESTARTS) {
          restarts++;
          if (pending) heard = `${heard} ${pending}`.trim();
          pending = "";
          try {
            session();
            return;
          } catch {
            /* fall through and finish */
          }
        }
        if (!done) finish();
        else void maybeEnd();
      };
      current = r;
      srRunning = true;
      r.start();
    };

    setError(null);
    setInterim("");
    setListening(true);
    if (Ctor) {
      waitForSilence();
      try {
        session();
      } catch {
        srRunning = false;
        finish();
      }
    }
  }, []);

  const stop = useCallback(() => finishing.current(), []);

  return { support, mic, listening, interim, error, start, stop, requestMic };
}
