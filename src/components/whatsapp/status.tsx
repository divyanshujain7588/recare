import { Pill } from "@/components/shared/status-badge";

const LABEL: Record<string, { label: string; tone: "blue" | "amber" | "violet" | "green" | "slate" }> = {
  BOT: { label: "Bot", tone: "slate" },
  HANDOFF_REQUESTED: { label: "Waiting for reply", tone: "amber" },
  WITH_STAFF: { label: "With reception", tone: "blue" },
  ESCALATED: { label: "With doctor", tone: "violet" },
  RESOLVED: { label: "Resolved", tone: "green" },
};

export function ConversationStatusBadge({ status }: { status: string }) {
  const s = LABEL[status] ?? { label: status, tone: "slate" as const };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}
