import { cn } from "@/lib/utils";

/**
 * ReCare mark: a medical plus inside a circular "renew" arrow (care that comes back:
 * reminders, follow-ups, refills). Works at favicon size; one accent colour, no gradients.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} role="img" aria-label="ReCare">
      <rect width="32" height="32" rx="8" fill="#2563EB" />
      <path d="M24.2 11.2A9.4 9.4 0 1 0 25.4 17" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M26.6 7.6 24.6 12.4 19.8 10.6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16 11.2v9.6M11.2 16h9.6" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <LogoMark />
      {compact ? null : (
        <span className="text-[16px] font-semibold tracking-tight">
          <span className="text-primary">Re</span>Care
        </span>
      )}
    </div>
  );
}
