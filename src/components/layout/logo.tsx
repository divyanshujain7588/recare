import { Stethoscope } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Stethoscope className="size-4" />
      </span>
      {compact ? null : <span className="text-[15px] font-semibold tracking-tight">ClinicDesk</span>}
    </div>
  );
}
