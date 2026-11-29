import Link from "next/link";
import { Lock } from "lucide-react";
import { FEATURES, planFor, type Feature } from "@/lib/plans";
import { Button } from "@/components/ui/button";

/** Shown in place of a feature that the clinic's plan does not include. */
export function LockedFeature({ feature, showPlansLink = true }: { feature: Feature; showPlansLink?: boolean }) {
  const info = FEATURES[feature];
  const plan = planFor(feature);
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed bg-card px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <Lock className="size-5" />
      </span>
      <p className="mt-3 text-sm font-semibold">{info.label} is in the {plan.name} plan</p>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{info.description}.</p>
      {showPlansLink ? (
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link href="/clinic/settings?tab=plan">Compare plans</Link>
        </Button>
      ) : null}
    </div>
  );
}
