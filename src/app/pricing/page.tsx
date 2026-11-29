import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { PlanPicker } from "@/components/plans/plan-picker";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Plans",
  description: "ReCare plans: Basic, Pro and Pro Max. WhatsApp is included in every plan.",
};

/** Public plans page. Pick a plan to see what it includes. */
export default function PricingPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Link href="/" aria-label="ReCare home">
            <Logo />
          </Link>
          <Button asChild variant="outline" size="sm">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-10">
        <div className="mb-8 max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Choose a plan for your clinic</h1>
          <p className="mt-2 text-muted-foreground">
            Every plan includes the WhatsApp bot: patients book on WhatsApp, and get a thank-you, their digital prescription and their bill
            there after the visit. Select a plan to see exactly what it includes.
          </p>
        </div>
        <PlanPicker />
        <p className="mt-6 text-sm text-muted-foreground">
          Prices are being finalised. Write to{" "}
          <a href="mailto:support@houseoftech.ai" className="font-medium text-primary hover:underline">
            support@houseoftech.ai
          </a>{" "}
          for a demo.
        </p>
      </main>
    </div>
  );
}
