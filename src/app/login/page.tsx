import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth/session";
import { homePathFor } from "@/lib/auth/permissions";
import { LoginForm } from "./login-form";
import { Logo } from "@/components/layout/logo";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  const actor = await getActor();
  if (actor) redirect(homePathFor(actor.role));

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <h1 className="mt-6 text-xl font-semibold">Sign in to your clinic</h1>
          <p className="mt-1 text-sm text-muted-foreground">Reception, doctors and clinic admins</p>
        </div>
        <div className="rounded-lg border bg-card p-6 shadow-card">
          <LoginForm />
        </div>
        {process.env.NODE_ENV !== "production" || process.env.SHOW_DEMO_LOGINS === "true" ? (
          <div className="mt-6 rounded-lg border border-dashed bg-card/60 p-4 text-xs text-muted-foreground">
            <p className="mb-2 font-medium text-foreground">Demo accounts (password: Clinic@123)</p>
            <ul className="space-y-1">
              {[
                ["Clinic Admin", "admin@sanjeevani.test"],
                ["Receptionist", "reception@sanjeevani.test"],
                ["Doctor", "dr.arjun@sanjeevani.test"],
              ].map(([role, email]) => (
                <li key={email} className="flex justify-between gap-3">
                  <span>{role}</span>
                  <span className="font-mono text-foreground">{email}</span>
                </li>
              ))}
            </ul>
            {process.env.DEMO_MODE === "true" ? (
              <p className="mt-3 border-t pt-3">
                Patient side:{" "}
                <a href="/demo/whatsapp" className="font-medium text-primary hover:underline">
                  open the WhatsApp simulator
                </a>{" "}
                (no login).
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </main>
  );
}
