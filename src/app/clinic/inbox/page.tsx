import type { Metadata } from "next";
import Link from "next/link";
import { Lock, MessageSquare } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatMobile } from "@/lib/format";
import { formatTime, formatDateKey, toDateKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getConversationForStaff, listConversations } from "@/server/services/inbox";
import { listDoctors } from "@/server/services/appointments";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { SearchBox } from "@/components/doctor/search-box";
import { ConversationStatusBadge } from "@/components/whatsapp/status";
import { InboxChat } from "@/components/whatsapp/inbox-chat";
import { hasFeature } from "@/lib/plans";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "WhatsApp inbox" };

const FILTERS = [
  { v: "open", label: "Needs attention" },
  { v: "ESCALATED", label: "With doctor" },
  { v: "BOT", label: "Bot" },
  { v: "RESOLVED", label: "Resolved" },
  { v: "all", label: "All" },
] as const;

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function InboxPage({ searchParams }: PageProps<"/clinic/inbox">) {
  const actor = await requirePageAccess("inbox.view");
  const sp = await searchParams;
  const status = (str(sp.status) ?? "open") as (typeof FILTERS)[number]["v"];
  const q = str(sp.q);
  const [rows, doctors] = await Promise.all([listConversations(actor, { status, q }), listDoctors(actor)]);
  const selectedId = str(sp.c);
  let selected = null;
  if (selectedId) {
    try {
      selected = await getConversationForStaff(actor, selectedId);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
    }
  }
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { status, q, c: selectedId, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/clinic/inbox?${p.toString()}`;
  };

  return (
    <>
      <AutoRefresh intervalMs={5_000} />
      <PageHeader
        title="WhatsApp inbox"
        description="Patients who chose “Talk to clinic”. Medical questions are hidden here and handled by the doctor you escalate to."
      />
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <Card className={cn("gap-0 py-0", selected && "hidden lg:flex")}>
          <div className="space-y-2 border-b p-3">
            <SearchBox placeholder="Search patient or number" />
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter conversations">
              {FILTERS.map((f) => (
                <Link
                  key={f.v}
                  href={qs({ status: f.v, c: undefined })}
                  role="tab"
                  aria-selected={status === f.v}
                  className={cn(
                    "rounded-md border px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground",
                    status === f.v && "border-primary bg-accent text-accent-foreground",
                  )}
                >
                  {f.label}
                </Link>
              ))}
            </div>
          </div>
          {rows.length ? (
            <ul className="max-h-[640px] divide-y overflow-y-auto">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link
                    href={qs({ c: r.id })}
                    className={cn("flex gap-3 px-3 py-3 hover:bg-muted/60", selectedId === r.id && "bg-accent hover:bg-accent")}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">{r.patient?.fullName ?? r.waPhone}</span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {toDateKey(r.lastMessageAt) === toDateKey() ? formatTime(r.lastMessageAt) : formatDateKey(toDateKey(r.lastMessageAt))}
                        </span>
                      </div>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                        {r.lastMessage?.redacted ? <Lock className="size-3 shrink-0" /> : null}
                        <span className="truncate">{r.lastMessage?.redacted ? "Medical message" : r.lastMessage?.body ?? "No messages"}</span>
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <ConversationStatusBadge status={r.status} />
                        {r.escalatedTo && r.status === "ESCALATED" ? <span className="truncate text-[11px] text-muted-foreground">{r.escalatedTo}</span> : null}
                      </div>
                    </div>
                    {r.unread && r.status !== "RESOLVED" ? (
                      <span className="mt-0.5 flex h-5 min-w-5 items-center justify-center self-start rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                        {r.unread}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={MessageSquare} title="No conversations" description="Chats appear here when a patient taps “Talk to clinic”." />
          )}
        </Card>

        <Card className={cn("min-h-[520px] gap-0 py-0", !selected && "hidden lg:flex")}>
          {selected ? (
            <InboxChat
              key={selected.id}
              backHref={qs({ c: undefined })}
              conversation={{
                id: selected.id,
                status: selected.status,
                clinicalTopic: selected.clinicalTopic,
                escalatedTo: selected.escalatedTo?.user.name ?? null,
                patient: selected.patient
                  ? {
                      id: selected.patient.id,
                      fullName: selected.patient.fullName,
                      patientCode: selected.patient.patientCode,
                      mobile: formatMobile(selected.patient.mobile),
                      optedOut: !selected.patient.whatsappConsent && !!selected.patient.whatsappOptOutAt,
                    }
                  : null,
              }}
              messages={selected.messages}
              doctors={doctors.map((d) => ({ id: d.id, name: d.user.name, specialization: d.specialization }))}
              canEscalate={hasFeature(actor.clinicPlan, "doctorEscalation")}
            />
          ) : (
            <EmptyState icon={MessageSquare} title="Select a conversation" className="m-auto" />
          )}
        </Card>
      </div>
    </>
  );
}
