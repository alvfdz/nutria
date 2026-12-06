import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";

import { AUTH_BASE_PATH } from "@/lib/ai-assistants/endpoints";
import { preflightResponse, withCors } from "@/lib/ai-assistants/http";
import { isWellKnownPath } from "@/lib/ai-assistants/metadata";
import { getAuth } from "@/lib/auth/auth";

/**
 * `GET /.well-known/oauth-authorization-server[/api/auth]`: the
 * authorization-server metadata (RFC 8414), built by Better Auth's OAuth
 * provider. The issuer is Better Auth's base URL, `/api/auth`, so RFC 8414
 * puts its metadata at the `/api/auth` form; the bare form is there for
 * clients that look at the root.
 *
 * @param request The incoming request.
 * @param context The path after the well-known prefix.
 * @returns The metadata, or 404 for any other issuer.
 */
export async function GET(
  request: Request,
  context: RouteContext<"/.well-known/oauth-authorization-server/[[...path]]">,
): Promise<Response> {
  const { path } = await context.params;

  if (!isWellKnownPath(path, AUTH_BASE_PATH)) {
    return withCors(Response.json({ error: "Not found" }, { status: 404 }));
  }

  return withCors(await oauthProviderAuthServerMetadata(getAuth())(request));
}

/**
 * CORS preflight for browser-based MCP clients.
 *
 * @returns An empty 204 with the CORS headers.
 */
export function OPTIONS(): Response {
  return preflightResponse();
}
