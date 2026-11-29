import type { AppointmentStatus } from "@prisma/client";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = [
  { key: "BOOKED", label: "Booked" },
  { key: "CHECKED_IN", label: "Checked in" },
  { key: "WAITING", label: "Waiting" },
  { key: "IN_CONSULTATION", label: "In consultation" },
  { key: "COMPLETED", label: "Completed" },
] as const;

const ORDER: Record<string, number> = { BOOKED: 0, CHECKED_IN: 1, WAITING: 2, IN_CONSULTATION: 3, COMPLETED: 4 };

/** BOOKED → CHECKED_IN → WAITING → IN_CONSULTATION → COMPLETED, with CANCELLED / NO_SHOW shown as exits. */
export function VisitLifecycle({ status, className }: { status: AppointmentStatus; className?: string }) {
  if (status === "CANCELLED" || status === "NO_SHOW") {
    return (
      <p className={cn("text-sm font-medium text-muted-foreground", className)}>
        Visit {status === "CANCELLED" ? "cancelled" : "marked as no-show"}
      </p>
    );
  }
  const current = ORDER[status] ?? 0;
  return (
    <ol className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-xs", className)} aria-label="Visit status">
      {STEPS.map((s, i) => {
        const done = i < current || status === "COMPLETED";
        const active = i === current && status !== "COMPLETED";
        return (
          <li key={s.key} className="flex items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium",
                done && "bg-green-50 text-green-700",
                active && "bg-primary text-primary-foreground",
                !done && !active && "bg-muted text-muted-foreground",
              )}
              aria-current={active ? "step" : undefined}
            >
              {done ? <Check className="size-3" /> : null}
              {s.label}
            </span>
            {i < STEPS.length - 1 ? <span className="h-px w-3 bg-border" aria-hidden /> : null}
          </li>
        );
      })}
    </ol>
  );
}
