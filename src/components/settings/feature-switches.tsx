"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { setEnabledFeaturesAction } from "@/server/actions/clinic";
import { FEATURE_KEYS, FEATURES, hasFeature, planFor, type Feature, type PlanId } from "@/lib/plans";
import { Switch } from "@/components/ui/switch";
import { Pill } from "@/components/shared/status-badge";

/**
 * Extra features, off by default so the app stays simple for small clinics.
 * Each switch works only when the clinic's plan includes the feature.
 */
export function FeatureSwitches({ plan, enabled, canEdit }: { plan: PlanId; enabled: Feature[]; canEdit: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState<Feature[]>(enabled);
  const [pending, startTransition] = useTransition();

  const toggle = (feature: Feature, value: boolean) => {
    const next = value ? [...on, feature] : on.filter((f) => f !== feature);
    setOn(next);
    startTransition(async () => {
      const res = await setEnabledFeaturesAction(next);
      if (!res.ok) {
        toast.error(res.error);
        setOn(on);
        return;
      }
      toast.success(`${FEATURES[feature].label} ${value ? "switched on" : "switched off"}`);
      router.refresh();
    });
  };

  return (
    <ul className="divide-y">
      {FEATURE_KEYS.map((key) => {
        const info = FEATURES[key];
        const inPlan = hasFeature(plan, key);
        const id = `feature-${key}`;
        return (
          <li key={key} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
            <label htmlFor={id} className="min-w-0">
              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {info.label}
                {info.comingSoon ? (
                  <Pill tone="slate">Coming soon</Pill>
                ) : !inPlan ? (
                  <Pill tone="slate">{planFor(key).name} plan</Pill>
                ) : null}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{info.description}</span>
            </label>
            <Switch
              id={id}
              checked={inPlan && on.includes(key)}
              disabled={!canEdit || !inPlan || pending}
              onCheckedChange={(v) => toggle(key, v)}
              aria-label={`${info.label}`}
            />
          </li>
        );
      })}
      {!canEdit ? (
        <li className="pt-3 text-xs text-muted-foreground">Only a Clinic Admin can change these.</li>
      ) : (
        <li className="pt-3 text-xs text-muted-foreground">
          Locked features need a bigger plan. <Link href="/clinic/settings?tab=plan" className="text-primary hover:underline">Compare plans</Link>
        </li>
      )}
    </ul>
  );
}
