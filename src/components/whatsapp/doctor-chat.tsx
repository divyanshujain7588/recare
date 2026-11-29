"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, SendHorizontal } from "lucide-react";
import { toast } from "sonner";
import { doctorChatCloseAction, doctorChatReplyAction } from "@/server/actions/whatsapp";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ChatThread, type ThreadMessage } from "./chat-thread";
import { ConversationStatusBadge } from "./status";

export function DoctorChat({
  conversation: c,
  messages,
}: {
  conversation: { id: string; status: string; patient: { id: string; fullName: string; patientCode: string; mobile: string } | null };
  messages: ThreadMessage[];
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => endRef.current?.scrollIntoView({ block: "end" }), [messages.length]);
  const open = c.status === "ESCALATED";

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    startTransition(async () => {
      const res = await doctorChatReplyAction({ conversationId: c.id, body });
      if (!res.ok) toast.error(res.fieldErrors?.body ?? res.error);
      else {
        setBody("");
        router.refresh();
      }
    });
  };
  const close = () =>
    startTransition(async () => {
      const res = await doctorChatCloseAction({ conversationId: c.id });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(res.message);
        router.refresh();
      }
    });

  return (
    <div className="flex h-full min-h-[520px] flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          {c.patient ? (
            <Link href={`/doctor/patients/${c.patient.id}`} className="font-medium hover:text-primary hover:underline">
              {c.patient.fullName}
            </Link>
          ) : null}
          <p className="text-xs text-muted-foreground">{c.patient?.patientCode}</p>
        </div>
        <ConversationStatusBadge status={c.status} />
        {open ? (
          <Button variant="outline" size="sm" onClick={close} disabled={pending}>
            <CheckCircle2 /> Mark answered
          </Button>
        ) : null}
      </div>
      <div className="max-h-[560px] flex-1 overflow-y-auto bg-muted/30 px-4 py-3">
        <ChatThread
          messages={messages}
          documentHref={(m) => (m.attachmentType === "PRESCRIPTION" && m.attachmentId ? `/api/prescriptions/${m.attachmentId}/pdf` : null)}
        />
        <div ref={endRef} />
      </div>
      {open ? (
        <form onSubmit={send} className="flex items-end gap-2 border-t p-3">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="Reply to the patient. Your reply is hidden from reception."
            aria-label="Reply"
            disabled={pending}
          />
          <Button type="submit" disabled={pending || !body.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
            Send
          </Button>
        </form>
      ) : (
        <p className="border-t p-3 text-center text-xs text-muted-foreground">This question is closed.</p>
      )}
    </div>
  );
}
