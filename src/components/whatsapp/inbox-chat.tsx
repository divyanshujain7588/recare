"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Loader2, Lock, RotateCcw, SendHorizontal, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { inboxEscalateAction, inboxReplyAction, inboxStatusAction } from "@/server/actions/whatsapp";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/shared/form-field";
import { ChatThread, type ThreadMessage } from "./chat-thread";
import { ConversationStatusBadge } from "./status";

type Conversation = {
  id: string;
  status: string;
  clinicalTopic: boolean;
  escalatedTo: string | null;
  patient: { id: string; fullName: string; patientCode: string; mobile: string; optedOut: boolean } | null;
};

export function InboxChat({
  conversation: c,
  messages,
  doctors,
  backHref,
  canEscalate,
}: {
  conversation: Conversation;
  messages: ThreadMessage[];
  doctors: { id: string; name: string; specialization: string }[];
  backHref: string;
  canEscalate: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [doctorId, setDoctorId] = useState("");
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const reply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    startTransition(async () => {
      const res = await inboxReplyAction({ conversationId: c.id, body });
      if (!res.ok) {
        toast.error(res.fieldErrors?.body ?? res.error);
        return;
      }
      setBody("");
      router.refresh();
    });
  };

  const status = (action: "resolve" | "reopen") =>
    startTransition(async () => {
      const res = await inboxStatusAction({ conversationId: c.id, action });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(action === "resolve" ? "Conversation resolved" : "Conversation reopened");
        router.refresh();
      }
    });

  const escalate = () =>
    startTransition(async () => {
      const res = await inboxEscalateAction({ conversationId: c.id, doctorId, note });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message, { description: "Only that doctor can read the medical messages." });
      setEscalateOpen(false);
      router.refresh();
    });

  const closed = c.status === "RESOLVED";

  return (
    <div className="flex h-full min-h-[520px] flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <Button asChild variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Back to conversations">
          <Link href={backHref}>
            <ArrowLeft />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          {c.patient ? (
            <Link href={`/clinic/patients/${c.patient.id}`} className="font-medium hover:text-primary hover:underline">
              {c.patient.fullName}
            </Link>
          ) : (
            <span className="font-medium">Unknown number</span>
          )}
          <p className="text-xs text-muted-foreground">
            {c.patient ? `${c.patient.patientCode} · ${c.patient.mobile}` : null}
            {c.escalatedTo ? ` · escalated to ${c.escalatedTo}` : ""}
          </p>
        </div>
        <ConversationStatusBadge status={c.status} />
        <div className="flex gap-2">
          {!closed ? (
            <>
              {canEscalate ? (
                <Button variant="outline" size="sm" onClick={() => setEscalateOpen(true)} disabled={pending}>
                  <Stethoscope /> Escalate to doctor
                </Button>
              ) : null}
              <Button variant="outline" size="sm" onClick={() => status("resolve")} disabled={pending}>
                <CheckCircle2 /> Resolve
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={() => status("reopen")} disabled={pending}>
              <RotateCcw /> Reopen
            </Button>
          )}
        </div>
      </div>

      {c.clinicalTopic ? (
        <div className="flex items-start gap-2 border-b bg-violet-50 px-4 py-2 text-xs text-violet-900">
          <Lock className="mt-0.5 size-3.5 shrink-0" />
          The patient chose “Question for my doctor”. Their messages are hidden from reception. Escalate to the treating doctor to answer.
        </div>
      ) : null}

      <div className="max-h-[560px] flex-1 overflow-y-auto bg-muted/30 px-4 py-3">
        {messages.length ? (
          <ChatThread
            messages={messages}
            documentHref={(m) => (m.attachmentType === "INVOICE" && m.attachmentId ? `/api/invoices/${m.attachmentId}/pdf` : null)}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">No messages.</p>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={reply} className="flex items-end gap-2 border-t p-3">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={2}
          maxLength={1000}
          placeholder={c.patient?.optedOut ? "The patient replied STOP. You cannot message them." : "Type a reply. Do not share medical advice; escalate clinical questions."}
          disabled={pending || !!c.patient?.optedOut}
          aria-label="Reply"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
            }
          }}
        />
        <Button type="submit" disabled={pending || !body.trim() || !!c.patient?.optedOut}>
          {pending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          Send
        </Button>
      </form>

      <Dialog open={escalateOpen} onOpenChange={setEscalateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Escalate to a doctor</DialogTitle>
            <DialogDescription>The doctor will see the full conversation, including medical messages, and reply in the same chat.</DialogDescription>
          </DialogHeader>
          <FormField label="Doctor" required>
            <Select value={doctorId} onValueChange={setDoctorId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Choose a doctor">{doctors.find((d) => d.id === doctorId)?.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {doctors.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name} · {d.specialization}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Note for the audit log" htmlFor="esc-note" hint="Optional. Not sent to the patient.">
            <Textarea id="esc-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEscalateOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={escalate} disabled={pending || !doctorId}>
              {pending ? <Loader2 className="animate-spin" /> : <Stethoscope />}
              Escalate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
