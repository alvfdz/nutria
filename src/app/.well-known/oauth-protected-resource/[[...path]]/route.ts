import { MCP_PATH } from "@/lib/ai-assistants/endpoints";
import { preflightResponse, withCors } from "@/lib/ai-assistants/http";
import {
  isWellKnownPath,
  protectedResourceMetadata,
} from "@/lib/ai-assistants/metadata";

/**
 * `GET /.well-known/oauth-protected-resource[/api/mcp]`: the MCP endpoint's
 * protected-resource metadata (RFC 9728). The endpoint's 401 points at the
 * `/api/mcp` form; the bare form is there for clients that look at the root.
 *
 * @param _request The incoming request.
 * @param context The path after the well-known prefix.
 * @returns The metadata, or 404 for any other resource.
 */
export async function GET(
  _request: Request,
  context: RouteContext<"/.well-known/oauth-protected-resource/[[...path]]">,
): Promise<Response> {
  const { path } = await context.params;

  if (!isWellKnownPath(path, MCP_PATH)) {
    return withCors(Response.json({ error: "Not found" }, { status: 404 }));
  }

  return withCors(Response.json(protectedResourceMetadata()));
}

/**
 * CORS preflight for browser-based MCP clients.
 *
 * @returns An empty 204 with the CORS headers.
 */
export function OPTIONS(): Response {
  return preflightResponse();
}
