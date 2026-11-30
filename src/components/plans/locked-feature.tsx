import Link from "next/link";
import { Lock, ToggleLeft } from "lucide-react";
import { FEATURES, hasFeature, planFor, type Feature, type PlanId } from "@/lib/plans";
import { Button } from "@/components/ui/button";

/**
 * Shown in place of an extra feature that is not available: either the clinic's plan does not include it,
 * or the plan does but the clinic has not switched it on (Settings › Clinic profile › Extra features).
 */
export function LockedFeature({ feature, plan, showPlansLink = true }: { feature: Feature; plan: PlanId; showPlansLink?: boolean }) {
  const info = FEATURES[feature];
  const switchedOff = hasFeature(plan, feature);
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed bg-card px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
        {switchedOff ? <ToggleLeft className="size-5" /> : <Lock className="size-5" />}
      </span>
      <p className="mt-3 text-sm font-semibold">
        {switchedOff ? `${info.label} is switched off` : `${info.label} is in the ${planFor(feature).name} plan`}
      </p>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{info.description}.</p>
      {showPlansLink ? (
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link href={switchedOff ? "/clinic/settings?tab=profile" : "/clinic/settings?tab=plan"}>
            {switchedOff ? "Turn it on in Settings" : "Compare plans"}
          </Link>
        </Button>
      ) : switchedOff ? (
        <p className="mt-3 text-xs text-muted-foreground">A Clinic Admin can turn it on in Settings.</p>
      ) : null}
    </div>
  );
}
