import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "__session"; // same as src/lib/auth/session.ts

/**
 * Optimistic checks only:
 * - visitors without a session cookie are sent to /login for the clinic and doctor panels;
 * - the WhatsApp simulator (/demo) returns 404 unless DEMO_MODE=true.
 * Real authentication and role checks happen on the server in every layout, page, action and route.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/demo") && process.env.DEMO_MODE !== "true") {
    return new NextResponse("Not found", { status: 404 });
  }

  const hasSession = request.cookies.has(SESSION_COOKIE);
  if (!hasSession && (pathname.startsWith("/clinic") || pathname.startsWith("/doctor"))) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/clinic/:path*", "/doctor/:path*", "/demo/:path*"],
};
