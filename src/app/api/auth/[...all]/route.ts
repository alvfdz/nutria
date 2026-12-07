import { toNextJsHandler } from "better-auth/next-js";

import { preflightResponse, withCors } from "@/lib/ai-assistants/http";
import { getAuth } from "@/lib/auth/auth";

/**
 * OAuth endpoints AI assistants call directly, with no cookie: client
 * registration, tokens and revocation. Browser-based MCP clients call them
 * from another origin, so they answer CORS; every other auth endpoint is for
 * Nutria's own pages and stays same-origin.
 */
const CROSS_ORIGIN_PATHS = new Set([
  "/api/auth/oauth2/register",
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/revoke",
]);

/**
 * Tells whether a request is for one of {@link CROSS_ORIGIN_PATHS}.
 *
 * @param request The incoming request.
 * @returns `true` when its path is one of them.
 */
function isCrossOrigin(request: Request): boolean {
  return CROSS_ORIGIN_PATHS.has(new URL(request.url).pathname);
}

/**
 * Hands a request to Better Auth. Resolved per request rather than at module
 * scope so `next build` can import the route without a database.
 *
 * @param request The incoming `/api/auth/*` request.
 * @returns Better Auth's response (sign-in, sign-up, sign-out, session,
 * OAuth, …), with CORS headers on the endpoints AI assistants call.
 */
async function handle(request: Request): Promise<Response> {
  const response = await getAuth().handler(request);

  return isCrossOrigin(request) ? withCors(response) : response;
}

/** Better Auth's HTTP endpoints, mounted under `/api/auth/*`. */
export const { GET, POST } = toNextJsHandler(handle);

/**
 * CORS preflight for the OAuth endpoints AI assistants call.
 *
 * @param request The incoming request.
 * @returns An empty 204 with the CORS headers for those endpoints, a 404
 * for any other path.
 */
export function OPTIONS(request: Request): Response {
  return isCrossOrigin(request)
    ? preflightResponse()
    : new Response(null, { status: 404 });
}
