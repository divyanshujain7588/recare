import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquare, ShieldAlert } from "lucide-react";
import { requirePageAccess } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getEscalationForDoctor, listDoctorEscalations } from "@/server/services/inbox";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { ConversationStatusBadge } from "@/components/whatsapp/status";
import { DoctorChat } from "@/components/whatsapp/doctor-chat";
import { LockedFeature } from "@/components/plans/locked-feature";
import { featureOn } from "@/lib/plans";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Patient questions" };

export default async function DoctorMessagesPage({ searchParams }: PageProps<"/doctor/messages">) {
  const actor = await requirePageAccess("clinicalInbox.view");
  if (!featureOn(actor, "doctorEscalation")) {
    return (
      <>
        <PageHeader title="Patient questions" description="Medical questions from WhatsApp, routed privately to you." />
        <LockedFeature feature="doctorEscalation" plan={actor.clinicPlan} showPlansLink={false} />
      </>
    );
  }
  const sp = await searchParams;
  const rows = await listDoctorEscalations(actor);
  const selectedId = typeof sp.c === "string" ? sp.c : rows[0]?.id;
  let selected = null;
  let denied: string | null = null;
  if (selectedId) {
    try {
      selected = await getEscalationForDoctor(actor, selectedId);
    } catch (err) {
      if (err instanceof AppError) denied = err.message;
      else throw err;
    }
  }

  return (
    <>
      <AutoRefresh intervalMs={5_000} />
      <PageHeader
        title="Patient questions"
        description="Clinical questions from WhatsApp that reception escalated to you. Only you can read these. Access is logged."
      />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="gap-0 py-0">
          {rows.length ? (
            <ul className="max-h-[640px] divide-y overflow-y-auto">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/doctor/messages?c=${r.id}`} className={cn("flex gap-3 px-3 py-3 hover:bg-muted/60", selectedId === r.id && "bg-accent hover:bg-accent")}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">{r.patient?.fullName ?? "Unknown"}</span>
                        <span className="text-[11px] text-muted-foreground">{formatTime(r.lastMessageAt)}</span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{r.lastMessage?.body ?? ""}</p>
                      <div className="mt-1.5">
                        <ConversationStatusBadge status={r.status} />
                      </div>
                    </div>
                    {r.unread ? (
                      <span className="flex h-5 min-w-5 items-center justify-center self-start rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                        {r.unread}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={MessageSquare} title="No questions" description="Escalated WhatsApp questions appear here." />
          )}
        </Card>
        <Card className="min-h-[520px] gap-0 py-0">
          {selected ? (
            <DoctorChat
              key={selected.id}
              conversation={{ id: selected.id, status: selected.status, patient: selected.patient }}
              messages={selected.messages}
            />
          ) : denied ? (
            <EmptyState icon={ShieldAlert} title="No access" description={denied} className="m-auto" />
          ) : (
            <EmptyState icon={MessageSquare} title="Select a question" className="m-auto" />
          )}
        </Card>
      </div>
    </>
  );
}
