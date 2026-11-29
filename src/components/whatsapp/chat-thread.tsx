import { Check, CheckCheck, FileText, Lock } from "lucide-react";
import { formatDateKey, formatTime, toDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";

export type ThreadMessage = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  sender: "PATIENT" | "BOT" | "STAFF" | "DOCTOR" | "SYSTEM";
  body: string;
  buttons: { id: string; title: string }[];
  buttonId: string | null;
  attachmentType: "PRESCRIPTION" | "INVOICE" | null;
  attachmentId: string | null;
  status: string;
  redacted: boolean;
  createdAt: Date;
  sentBy: { name: string } | null;
};

const LABEL = { PATIENT: "Patient", BOT: "Bot", STAFF: "Reception", DOCTOR: "Doctor", SYSTEM: "System" } as const;

/** Read-only chat thread for staff and doctors (clinic's view: patient on the left). */
export function ChatThread({ messages, documentHref }: { messages: ThreadMessage[]; documentHref?: (m: ThreadMessage) => string | null }) {
  return (
    <div className="space-y-2">
      {messages.map((m, i) => {
        const fromPatient = m.direction === "INBOUND";
        const day = toDateKey(m.createdAt);
        const prevDay = i ? toDateKey(messages[i - 1]!.createdAt) : null;
        const href = documentHref?.(m);
        return (
          <div key={m.id}>
            {day !== prevDay ? (
              <p className="my-3 text-center text-[11px] text-muted-foreground">{day === toDateKey() ? "Today" : formatDateKey(day)}</p>
            ) : null}
            <div className={cn("flex", fromPatient ? "justify-start" : "justify-end")}>
              <div
                className={cn(
                  "max-w-[80%] rounded-lg border px-3 py-2 text-sm",
                  fromPatient ? "rounded-tl-none bg-card" : "rounded-tr-none border-transparent bg-accent",
                  m.redacted && "border-dashed bg-muted/60 text-muted-foreground",
                )}
              >
                <p className="mb-0.5 text-[11px] font-semibold text-muted-foreground">
                  {LABEL[m.sender]}
                  {m.sentBy ? ` · ${m.sentBy.name}` : ""}
                  {m.buttonId && !m.redacted ? " · tapped a button" : ""}
                </p>
                {m.attachmentType && href ? (
                  <a href={href} target="_blank" rel="noopener" className="mb-1 flex items-center gap-2 rounded-md border bg-card p-2 text-xs hover:bg-muted">
                    <FileText className="size-4 text-red-600" /> {m.attachmentType === "INVOICE" ? "Bill (PDF)" : "Prescription (PDF)"}
                  </a>
                ) : null}
                <p className="whitespace-pre-line">
                  {m.redacted ? <Lock className="mr-1 inline size-3.5" /> : null}
                  {m.body}
                </p>
                {m.buttons.length ? (
                  <p className="mt-1 text-[11px] text-muted-foreground">Buttons: {m.buttons.map((b) => b.title).join(" · ")}</p>
                ) : null}
                <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
                  {formatTime(m.createdAt)}
                  {!fromPatient ? (
                    m.status === "READ" ? (
                      <CheckCheck className="size-3.5 text-sky-600" aria-label="Read" />
                    ) : m.status === "DELIVERED" ? (
                      <CheckCheck className="size-3.5" aria-label="Delivered" />
                    ) : (
                      <Check className="size-3.5" aria-label="Sent" />
                    )
                  ) : null}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
