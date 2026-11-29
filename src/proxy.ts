import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "clinic_session";

/**
 * Optimistic redirect only: sends visitors without a session cookie to /login.
 * Real authentication and role checks happen on the server in every layout, page and action.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = request.cookies.has(SESSION_COOKIE);

  if (!hasSession && (pathname.startsWith("/clinic") || pathname.startsWith("/doctor"))) {
    const url = new URL("/login", request.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/clinic/:path*", "/doctor/:path*"],
};
