import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast first check: send visitors without a session cookie to the login page.
 * This only looks at the cookie. Every page and action still verifies the
 * session on the server (src/lib/session.ts).
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname === "/login" || pathname.startsWith("/login/")) {
    return NextResponse.next();
  }

  if (!getSessionCookie(request)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // API routes check the session themselves; /api/auth and /api/health are public. The logo,
  // icons and solar photos are public so the sign-in page and the browser tab can show them.
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|robots.txt|logo.png|icon.png|apple-icon.png|photos/).*)"],
};
