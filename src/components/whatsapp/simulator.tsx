"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, FileText, FlaskConical, Loader2, Search, SendHorizontal, Smartphone, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { simSelectPatientAction, simSendAction, simSyncAction } from "@/server/actions/whatsapp";
import { formatMobile } from "@/lib/format";
import { formatDateKey, formatTime, toDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Message = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  sender: "PATIENT" | "BOT" | "STAFF" | "DOCTOR" | "SYSTEM";
  body: string;
  buttons: { id: string; title: string }[];
  attachmentType: "PRESCRIPTION" | "INVOICE" | null;
  attachmentId: string | null;
  status: "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED" | "RECEIVED";
  createdAt: Date;
};
type Chat = { status: string; messages: Message[] };
type Patient = { id: string; fullName: string; patientCode: string; mobile: string; whatsappConsent: boolean; whatsappOptOutAt: Date | null };
type Consent = { whatsappConsent: boolean; whatsappOptOutAt: Date | null };

const SENDER_LABEL: Record<Message["sender"], string> = {
  PATIENT: "You",
  BOT: "Clinic assistant",
  STAFF: "Clinic reception",
  DOCTOR: "Your doctor",
  SYSTEM: "Clinic",
};

const QUICK = [
  { label: "Hi", text: "Hi" },
  { label: "Book appointment", buttonId: "m:book", title: "Book appointment" },
  { label: "My appointments", buttonId: "m:upcoming", title: "My appointments" },
  { label: "STOP", text: "STOP" },
  { label: "START", text: "START" },
  { label: "Emergency test", text: "I have chest pain" },
];

function Ticks({ m }: { m: Message }) {
  if (m.direction === "INBOUND") {
    return (
      <span className="inline-flex items-center text-sky-600" title="Received by the clinic">
        <CheckCheck className="size-3.5" />
      </span>
    );
  }
  if (m.status === "READ") return <CheckCheck className="size-3.5 text-sky-600" aria-label="Read" />;
  if (m.status === "DELIVERED") return <CheckCheck className="size-3.5 text-slate-400" aria-label="Delivered" />;
  return <Check className="size-3.5 text-slate-400" aria-label="Sent" />;
}

export function WhatsAppSimulator({
  patients,
  selected,
  initialChat,
  initialConsent,
}: {
  patients: Patient[];
  selected: { id: string; fullName: string; patientCode: string; mobile: string; clinicName: string } | null;
  initialChat: Chat | null;
  initialConsent: Consent | null;
}) {
  const router = useRouter();
  const [chat, setChat] = useState<Chat | null>(initialChat);
  const [consent, setConsent] = useState<Consent | null>(initialConsent);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [sending, startSend] = useTransition();
  const [switching, startSwitch] = useTransition();
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  // Reset when the server sends a different patient.
  const [shownFor, setShownFor] = useState(selected?.id ?? null);
  if ((selected?.id ?? null) !== shownFor) {
    setShownFor(selected?.id ?? null);
    setChat(initialChat);
    setConsent(initialConsent);
  }

  // Poll for clinic messages (staff replies, notifications). Showing them marks them delivered/read.
  useEffect(() => {
    if (!selected) return;
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const res = await simSyncAction();
      if (res.ok && res.data) {
        setChat(res.data.chat);
        setConsent(res.data.consent);
      }
    }, 2500);
    return () => clearInterval(t);
  }, [selected]);

  useEffect(() => {
    const n = chat?.messages.length ?? 0;
    if (n !== lastCount.current) {
      lastCount.current = n;
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }
  }, [chat]);

  const send = (input: { text?: string; buttonId?: string; buttonTitle?: string }) =>
    startSend(async () => {
      const res = await simSendAction(input);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setChat(res.data);
      setText("");
    });

  const choose = (id: string) =>
    startSwitch(async () => {
      const res = await simSelectPatientAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      router.refresh();
      // On phones the chat sits above the patient list; bring it into view.
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? patients.filter((p) => `${p.fullName} ${p.patientCode} ${p.mobile}`.toLowerCase().includes(term)) : patients;
  }, [patients, q]);

  // Only the newest message with buttons is interactive, like WhatsApp quick replies.
  const lastButtonsId = [...(chat?.messages ?? [])].reverse().find((m) => m.direction === "OUTBOUND" && m.buttons.length)?.id;
  const optedOut = consent ? !consent.whatsappConsent && !!consent.whatsappOptOutAt : false;

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
        <FlaskConical className="mr-1.5 inline size-4" />
        <strong>WhatsApp simulator (demo mode).</strong> Not connected to WhatsApp. Messages are stored in the clinic database and
        nothing is sent to a real phone.
      </div>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[320px_1fr]">
        <aside id="demo-patients" className="scroll-mt-4 space-y-4">
          <div className="rounded-lg border bg-card p-4 shadow-card">
            <p className="text-sm font-semibold">Play as a patient</p>
            <p className="mt-1 text-xs text-muted-foreground">Choose a fictional demo patient. This window acts as their phone.</p>
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patients" className="pl-8" aria-label="Search demo patients" />
            </div>
            <ul className="mt-2 max-h-[46vh] space-y-0.5 overflow-y-auto" aria-label="Demo patients">
              {filtered.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => choose(p.id)}
                    disabled={switching}
                    aria-current={selected?.id === p.id}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                      selected?.id === p.id && "bg-accent text-accent-foreground hover:bg-accent",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{p.fullName}</span>
                      <span className="block text-xs text-muted-foreground">{p.patientCode}</span>
                    </span>
                    {p.whatsappOptOutAt && !p.whatsappConsent ? (
                      <span className="shrink-0 rounded bg-red-50 px-1.5 text-[10px] font-medium text-red-700">STOP</span>
                    ) : !p.whatsappConsent ? (
                      <span className="shrink-0 rounded bg-muted px-1.5 text-[10px] text-muted-foreground">No consent</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border bg-card p-4 text-xs text-muted-foreground shadow-card">
            <p className="mb-2 text-sm font-semibold text-foreground">Try</p>
            <ul className="list-disc space-y-1 pl-4">
              <li>Book an appointment, then open the reception queue in another window.</li>
              <li>Talk to clinic → reply from the clinic inbox.</li>
              <li>Reply STOP to opt out; START to subscribe again.</li>
              <li>Type an emergency word to see the 112 disclaimer.</li>
            </ul>
            <p className="mt-3">The bot is menu-based and never gives medical advice.</p>
          </div>
        </aside>

        <section aria-label="Patient phone" className={cn("flex justify-center", selected && "max-lg:order-first")}>
          <div className="flex h-[min(780px,calc(100dvh-7rem))] w-full max-w-[420px] flex-col overflow-hidden rounded-[2rem] border-8 border-slate-900 bg-[#efeae2] shadow-xl max-lg:h-[calc(100dvh-6.5rem)] max-lg:min-h-[480px] max-lg:rounded-2xl max-lg:border-4">
            <header className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
              <span className="flex size-9 items-center justify-center rounded-full bg-white/15">
                <Stethoscope className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{selected?.clinicName ?? "Clinic"}</p>
                <p className="truncate text-[11px] text-white/80">
                  {selected ? `Chatting as ${selected.fullName} · ${formatMobile(selected.mobile)}` : "Choose a patient to start"}
                </p>
              </div>
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium tracking-wide uppercase max-lg:hidden">Simulator</span>
              {selected ? (
                <button
                  type="button"
                  onClick={() => document.getElementById("demo-patients")?.scrollIntoView({ behavior: "smooth" })}
                  className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium hover:bg-white/25 lg:hidden"
                >
                  Change patient
                </button>
              ) : null}
            </header>

            {optedOut ? (
              <div className="bg-red-50 px-3 py-1.5 text-center text-xs text-red-800">Unsubscribed (STOP). The clinic cannot send updates. Reply START to subscribe.</div>
            ) : null}

            <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-3" aria-live="polite">
              {!selected ? (
                <div className="mt-24 flex flex-col items-center text-center text-sm text-slate-600">
                  <Smartphone className="mb-2 size-8" />
                  Choose a demo patient to start.
                </div>
              ) : !chat?.messages.length ? (
                <div className="mt-24 text-center text-sm text-slate-600">No messages yet. Say “Hi” to start.</div>
              ) : (
                chat.messages.map((m, i) => {
                  const mine = m.direction === "INBOUND";
                  const day = toDateKey(new Date(m.createdAt));
                  const prevDay = i > 0 ? toDateKey(new Date(chat.messages[i - 1]!.createdAt)) : null;
                  return (
                    <div key={m.id}>
                      {day !== prevDay ? (
                        <p className="my-2 text-center">
                          <span className="rounded-md bg-white/80 px-2 py-0.5 text-[11px] text-slate-600 shadow-sm">
                            {day === toDateKey() ? "Today" : formatDateKey(day)}
                          </span>
                        </p>
                      ) : null}
                      <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
                        <div
                          className={cn(
                            "max-w-[85%] rounded-lg px-2.5 py-1.5 text-[13px] leading-snug text-slate-900 shadow-sm",
                            mine ? "rounded-tr-none bg-[#d9fdd3]" : "rounded-tl-none bg-white",
                          )}
                        >
                          {!mine ? <p className="mb-0.5 text-[11px] font-semibold text-[#075e54]">{SENDER_LABEL[m.sender]}</p> : null}
                          {m.attachmentType ? (
                            <a
                              href={`/api/demo/whatsapp/documents/${m.id}`}
                              target="_blank"
                              rel="noopener"
                              className="mb-1 flex items-center gap-2 rounded-md bg-slate-100 p-2 hover:bg-slate-200"
                            >
                              <FileText className="size-6 text-red-600" />
                              <span className="text-xs">
                                <span className="block font-medium">{m.attachmentType === "PRESCRIPTION" ? "Prescription.pdf" : "Bill.pdf"}</span>
                                <span className="text-slate-500">Tap to open</span>
                              </span>
                            </a>
                          ) : null}
                          <p className="whitespace-pre-line">{m.body}</p>
                          <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                            {formatTime(new Date(m.createdAt))}
                            <Ticks m={m} />
                          </p>
                          {m.buttons.length ? (
                            <div className="-mx-2.5 mt-1.5 border-t">
                              {m.buttons.map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  disabled={m.id !== lastButtonsId || sending}
                                  onClick={() => send({ buttonId: b.id, buttonTitle: b.title })}
                                  className="block w-full border-b px-2 py-1.5 text-center text-[13px] font-medium text-sky-700 last:border-b-0 hover:bg-sky-50 disabled:cursor-default disabled:text-slate-400 disabled:hover:bg-transparent"
                                >
                                  {b.title}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {selected ? (
              <div className="border-t border-black/5 bg-[#f0f2f5] px-2 py-2">
                <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Quick replies">
                  {QUICK.map((qk) => (
                    <button
                      key={qk.label}
                      type="button"
                      disabled={sending}
                      onClick={() => send(qk.text ? { text: qk.text } : { buttonId: qk.buttonId, buttonTitle: qk.title })}
                      className="shrink-0 rounded-full border bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {qk.label}
                    </button>
                  ))}
                </div>
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (text.trim()) send({ text });
                  }}
                >
                  <Input
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Type a message"
                    className="h-10 rounded-full bg-white"
                    aria-label="Message"
                    maxLength={1000}
                  />
                  <Button type="submit" size="icon" className="size-10 shrink-0 rounded-full bg-[#00a884] hover:bg-[#029374]" disabled={sending || !text.trim()} aria-label="Send">
                    {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
                  </Button>
                </form>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
