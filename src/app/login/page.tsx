import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth/session";
import { homePathFor } from "@/lib/auth/permissions";
import { LoginForm } from "./login-form";
import { isGoogleEnabled } from "@/lib/auth/google";
import { Logo } from "@/components/layout/logo";

export const metadata: Metadata = { title: "Sign in" };

const GOOGLE_ERRORS: Record<string, string> = {
  google_no_account: "This Google account is not linked to an active ReCare staff account. Ask your Clinic Admin to add your email.",
  google_failed: "Google sign-in did not complete. Please try again.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const actor = await getActor();
  if (actor) redirect(homePathFor(actor.role));
  const sp = await searchParams;
  const googleError = typeof sp.error === "string" ? GOOGLE_ERRORS[sp.error] : undefined;

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <h1 className="mt-6 text-xl font-semibold">Sign in to your clinic</h1>
          <p className="mt-1 text-sm text-muted-foreground">Reception, doctors and clinic admins</p>
        </div>
        <div className="rounded-lg border bg-card p-6 shadow-card">
          {googleError ? (
            <p role="alert" className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {googleError}
            </p>
          ) : null}
          {isGoogleEnabled() ? (
            <>
              <a
                href="/api/auth/google"
                className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border bg-card text-sm font-medium hover:bg-muted"
              >
                <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                  <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
                  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
                  <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
                  <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
                </svg>
                Continue with Google
              </a>
              <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> or use email <span className="h-px flex-1 bg-border" />
              </div>
            </>
          ) : null}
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
