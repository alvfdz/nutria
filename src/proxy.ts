import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

import {
  buildContentSecurityPolicy,
  createNonce,
  NONCE_HEADER,
} from "@/lib/security/csp";

/**
 * Paths a request without a session cookie may reach: signing in, first-run
 * setup, and the MCP endpoint, whose callers are AI assistants holding a
 * Bearer token instead of a cookie. The endpoint checks that token itself, and
 * its 401 must carry the challenge that tells an assistant where to sign in.
 */
const PUBLIC_PATHS = new Set(["/login", "/setup", "/api/mcp"]);

/**
 * Prefix of the discovery documents AI assistants read before they have any
 * credential: the OAuth protected-resource and authorization-server metadata.
 */
const WELL_KNOWN_PREFIX = "/.well-known/";

/**
 * Tells whether a path is open without a session cookie.
 *
 * @param pathname The request's path.
 * @returns `true` for {@link PUBLIC_PATHS} and the well-known documents.
 */
function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith(WELL_KNOWN_PREFIX);
}

/**
 * Optimistic auth gate in front of every route. It only checks that a session
 * cookie is present, never that it is valid: that would cost a database
 * lookup on every request, prefetches included. The authoritative check is
 * `requireUser()` in each page and server action (`src/lib/auth/session.ts`);
 * this just keeps signed-out visitors from rendering app pages at all.
 *
 * Signed-out page requests are redirected to `/login?next=<path>` so signing
 * in returns to where the visitor was heading; API requests get a 401
 * instead, since a redirect means nothing to a `fetch`.
 *
 * It also sets the `Content-Security-Policy`, with a fresh nonce per request.
 * The nonce goes to rendering in the request's own CSP header, where Next.js
 * reads it for its scripts, and in `x-nonce`, where the root layout reads it
 * for the theme script.
 *
 * @param request The incoming request.
 * @returns A pass-through, a redirect to the login screen, or a 401, each
 * carrying the policy.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const nonce = createNonce();
  const policy = buildContentSecurityPolicy(nonce, {
    dev: process.env.NODE_ENV === "development",
  });

  let response: NextResponse;

  if (isPublic(pathname) || getSessionCookie(request)) {
    const headers = new Headers(request.headers);
    headers.set(NONCE_HEADER, nonce);
    headers.set("Content-Security-Policy", policy);
    response = NextResponse.next({ request: { headers } });
  } else if (pathname.startsWith("/api/")) {
    response = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  } else {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") loginUrl.searchParams.set("next", pathname + search);
    response = NextResponse.redirect(loginUrl);
  }

  response.headers.set("Content-Security-Policy", policy);
  return response;
}

/**
 * Runs the proxy on everything except Better Auth's own endpoints (signing in
 * must work while signed out), Next.js build assets, and static files served
 * from `public/` (any last path segment with an extension). The exclusions
 * end in `/` so a sibling such as `/api/authors` stays gated.
 */
export const config = {
  matcher: ["/((?!api/auth/|_next/static/|_next/image|.*\\.[^/]+$).*)"],
};
