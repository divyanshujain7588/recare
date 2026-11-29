import type { AppointmentStatus, AppointmentType, InvoiceStatus, OnlineMode, QueueStatus } from "@prisma/client";
import { Building2, MessageSquare, Phone, Video } from "lucide-react";
import { cn } from "@/lib/utils";

type Tone = "blue" | "green" | "amber" | "red" | "slate" | "violet";

const TONES: Record<Tone, string> = {
  blue: "bg-blue-50 text-blue-700 ring-blue-600/15",
  green: "bg-green-50 text-green-700 ring-green-600/15",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
  red: "bg-red-50 text-red-700 ring-red-600/15",
  slate: "bg-slate-100 text-slate-700 ring-slate-500/15",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/15",
};

export function Pill({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const APPOINTMENT: Record<AppointmentStatus, { label: string; tone: Tone }> = {
  BOOKED: { label: "Booked", tone: "blue" },
  CHECKED_IN: { label: "Checked in", tone: "slate" },
  WAITING: { label: "Waiting", tone: "amber" },
  IN_CONSULTATION: { label: "With doctor", tone: "violet" },
  COMPLETED: { label: "Completed", tone: "green" },
  CANCELLED: { label: "Cancelled", tone: "slate" },
  NO_SHOW: { label: "No-show", tone: "red" },
};

const QUEUE: Record<QueueStatus, { label: string; tone: Tone }> = {
  WAITING: { label: "Waiting", tone: "amber" },
  IN_CONSULTATION: { label: "With doctor", tone: "violet" },
  COMPLETED: { label: "Done", tone: "green" },
  SKIPPED: { label: "Skipped", tone: "red" },
  CANCELLED: { label: "Removed", tone: "slate" },
};

const INVOICE: Record<InvoiceStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "slate" },
  UNPAID: { label: "Unpaid", tone: "amber" },
  PARTIALLY_PAID: { label: "Part paid", tone: "amber" },
  PAID: { label: "Paid", tone: "green" },
  CANCELLED: { label: "Cancelled", tone: "slate" },
};

export function AppointmentStatusBadge({ status }: { status: AppointmentStatus }) {
  const s = APPOINTMENT[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

export function QueueStatusBadge({ status }: { status: QueueStatus }) {
  const s = QUEUE[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  const s = INVOICE[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

const ONLINE_MODE_LABEL: Record<OnlineMode, string> = { AUDIO: "Audio", VIDEO: "Video", CHAT: "Chat" };
const ONLINE_MODE_ICON = { AUDIO: Phone, VIDEO: Video, CHAT: MessageSquare } as const;

export function AppointmentTypeLabel({ type, mode }: { type: AppointmentType; mode?: OnlineMode | null }) {
  const Icon = mode ? ONLINE_MODE_ICON[mode] : Video;
  return type === "ONLINE" ? (
    <span className="inline-flex items-center gap-1 text-xs text-violet-700">
      <Icon className="size-3.5" /> Online{mode ? ` · ${ONLINE_MODE_LABEL[mode]}` : ""}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Building2 className="size-3.5" /> In-person
    </span>
  );
}

export const APPOINTMENT_STATUS_OPTIONS = Object.entries(APPOINTMENT).map(([value, v]) => ({ value, label: v.label }));
