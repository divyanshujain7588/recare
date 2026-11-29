"use client";

import { useState } from "react";
import { Check, Clock, Minus, MessageCircle, Users } from "lucide-react";
import { CORE_FEATURES, FEATURES, PLANS, PRICE_TBD, type Feature, type PlanId } from "@/lib/plans";
import { cn } from "@/lib/utils";

const ALL_FEATURES = Object.keys(FEATURES) as Feature[];

/**
 * Three plan cards. Selecting one shows exactly what it includes.
 * `current` marks the clinic's plan; `action` renders a button for the selected plan (e.g. switch, contact).
 */
export function PlanPicker({
  current,
  initial,
  action,
}: {
  current?: PlanId;
  initial?: PlanId;
  action?: (plan: PlanId) => React.ReactNode;
}) {
  const [selected, setSelected] = useState<PlanId>(initial ?? current ?? "PRO");
  const plan = PLANS.find((p) => p.id === selected)!;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Plans">
        {PLANS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={selected === p.id}
            onClick={() => setSelected(p.id)}
            className={cn(
              "relative rounded-lg border bg-card p-5 text-left shadow-card transition-colors hover:border-primary/50",
              selected === p.id && "border-primary ring-2 ring-primary/20",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-lg font-semibold">{p.name}</span>
              {current === p.id ? (
                <span className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-medium text-green-700">Current plan</span>
              ) : p.recommended ? (
                <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground">Most popular</span>
              ) : null}
            </div>
            <p className="mt-1 min-h-10 text-sm text-muted-foreground">{p.tagline}</p>
            <p className="mt-4 text-sm font-medium">{p.price != null ? `₹${p.price.toLocaleString("en-IN")} / month` : PRICE_TBD}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Users className="size-3.5" />
              {p.doctorLimit == null ? "Unlimited doctors" : `Up to ${p.doctorLimit} doctor${p.doctorLimit === 1 ? "" : "s"}`}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-green-700">
              <MessageCircle className="size-3.5" /> WhatsApp included
            </p>
          </button>
        ))}
      </div>

      <div className="rounded-lg border bg-card p-5 shadow-card" aria-live="polite">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-base font-semibold">What {plan.name} includes</p>
            <p className="text-sm text-muted-foreground">{plan.tagline}</p>
          </div>
          {action ? action(plan.id) : null}
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">In every plan</p>
            <ul className="space-y-1.5 text-sm">
              {CORE_FEATURES.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-green-600" /> {f}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Plan features</p>
            <ul className="space-y-2 text-sm">
              {ALL_FEATURES.map((f) => {
                const included = plan.features.includes(f);
                const info = FEATURES[f];
                return (
                  <li key={f} className={cn("flex items-start gap-2", !included && "text-muted-foreground")}>
                    {included ? (
                      info.comingSoon ? (
                        <Clock className="mt-0.5 size-4 shrink-0 text-amber-600" aria-label="Coming soon" />
                      ) : (
                        <Check className="mt-0.5 size-4 shrink-0 text-green-600" aria-label="Included" />
                      )
                    ) : (
                      <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" aria-label="Not included" />
                    )}
                    <span>
                      <span className={cn("font-medium", included && "text-foreground")}>{info.label}</span>
                      {included && info.comingSoon ? <span className="ml-1.5 text-xs text-amber-700">Coming soon</span> : null}
                      <span className="block text-xs text-muted-foreground">{info.description}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
