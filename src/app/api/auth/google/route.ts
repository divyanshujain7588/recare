import { NextResponse, type NextRequest } from "next/server";
import { appOrigin, buildAuthUrl, GOOGLE_COOKIE, googleConfig, newOAuthSecrets } from "@/lib/auth/google";

/** Starts "Sign in with Google". 404 when Google login is not configured. */
export async function GET(req: NextRequest) {
  const cfg = googleConfig();
  if (!cfg) return new NextResponse("Not found", { status: 404 });
  const s = newOAuthSecrets();
  const redirectUri = `${appOrigin(req.nextUrl.origin)}/api/auth/google/callback`;
  const res = NextResponse.redirect(
    buildAuthUrl({ clientId: cfg.clientId, redirectUri, state: s.state, nonce: s.nonce, challenge: s.challenge, hd: cfg.allowedDomain }),
  );
  res.cookies.set(GOOGLE_COOKIE, `${s.state}.${s.nonce}.${s.verifier}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return res;
}
