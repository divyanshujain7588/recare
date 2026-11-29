"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { setPlanAction } from "@/server/actions/clinic";
import { getPlan, type PlanId } from "@/lib/plans";
import { Button } from "@/components/ui/button";
import { PlanPicker } from "./plan-picker";

/** Plan tab in Settings. In demo mode the admin can switch plans to show which features unlock. */
export function PlanSettings({ current, canSwitch, demoMode }: { current: PlanId; canSwitch: boolean; demoMode: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const switchTo = (plan: PlanId) =>
    startTransition(async () => {
      const res = await setPlanAction(plan);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`Switched to ${getPlan(plan).name}`, { description: "Menus and features now follow this plan." });
        router.refresh();
      }
    });

  return (
    <PlanPicker
      current={current}
      action={(plan) =>
        plan === current ? (
          <span className="text-sm font-medium text-green-700">Your current plan</span>
        ) : canSwitch && demoMode ? (
          <Button onClick={() => switchTo(plan)} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Switch to {getPlan(plan).name} (demo)
          </Button>
        ) : (
          <Button asChild variant="outline">
            <a href={`mailto:support@houseoftech.ai?subject=${encodeURIComponent(`ReCare ${getPlan(plan).name} plan`)}`}>Contact us to change plan</a>
          </Button>
        )
      }
    />
  );
}
