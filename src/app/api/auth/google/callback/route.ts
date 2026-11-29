import { NextResponse, type NextRequest } from "next/server";
import { appOrigin, exchangeCode, GOOGLE_COOKIE, googleConfig, safeEqual, verifyIdToken } from "@/lib/auth/google";
import { createSession } from "@/lib/auth/session";
import { homePathFor } from "@/lib/auth/permissions";
import { findStaffForGoogle } from "@/server/services/auth";

/** Google redirects here. Only existing, active staff accounts can sign in. */
export async function GET(req: NextRequest) {
  const cfg = googleConfig();
  if (!cfg) return new NextResponse("Not found", { status: 404 });
  const origin = appOrigin(req.nextUrl.origin);
  const fail = (code: string) => {
    const res = NextResponse.redirect(`${origin}/login?error=${code}`);
    res.cookies.delete({ name: GOOGLE_COOKIE, path: "/api/auth/google" });
    return res;
  };

  const [state, nonce, verifier] = (req.cookies.get(GOOGLE_COOKIE)?.value ?? "").split(".");
  const code = req.nextUrl.searchParams.get("code");
  const returnedState = req.nextUrl.searchParams.get("state") ?? "";
  if (!state || !nonce || !verifier || !code || !safeEqual(state, returnedState)) return fail("google_failed");

  try {
    const idToken = await exchangeCode({ code, verifier, redirectUri: `${origin}/api/auth/google/callback`, clientId: cfg.clientId, clientSecret: cfg.clientSecret });
    const identity = await verifyIdToken(idToken, { clientId: cfg.clientId, nonce, allowedDomain: cfg.allowedDomain });
    const user = await findStaffForGoogle(identity.email);
    if (!user) return fail("google_no_account");
    await createSession(user.id, { userAgent: req.headers.get("user-agent"), ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null });
    const res = NextResponse.redirect(`${origin}${homePathFor(user.role)}`);
    res.cookies.delete({ name: GOOGLE_COOKIE, path: "/api/auth/google" });
    return res;
  } catch (err) {
    console.error("[google-login]", (err as Error).message);
    return fail("google_failed");
  }
}
