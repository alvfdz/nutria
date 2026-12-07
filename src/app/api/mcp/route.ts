import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { mcpUrl } from "@/lib/ai-assistants/endpoints";
import { InvalidAccessTokenError } from "@/lib/ai-assistants/errors";
import {
  accessTokenChallenge,
  MCP_RATE_LIMIT_PER_MIN,
  preflightResponse,
  rateLimitedResponse,
  withCors,
} from "@/lib/ai-assistants/http";
import { findAccessGrant } from "@/lib/ai-assistants/repository";
import { createMcpServer } from "@/lib/ai-assistants/server";
import { parseBearerToken } from "@/lib/ai-assistants/tokens";
import type { AccessGrant } from "@/lib/ai-assistants/types";
import { RateLimiter } from "@/lib/rate-limit";

/** Most Owners the limiter tracks at once; far above a single-owner instance. */
const RATE_LIMIT_MAX_KEYS = 1000;

/** Allowance per Owner, keyed by the Owner a request's token was issued to. */
const limiter = new RateLimiter({
  perMinute: MCP_RATE_LIMIT_PER_MIN,
  maxKeys: RATE_LIMIT_MAX_KEYS,
});

/**
 * Resolves a request's access token to the grant behind it.
 *
 * @param request The incoming request.
 * @returns The grant, or the challenge to answer with when there is none.
 */
async function authenticate(request: Request): Promise<AccessGrant | Response> {
  try {
    const token = parseBearerToken(request.headers.get("Authorization"));
    return await findAccessGrant(token);
  } catch (error) {
    if (error instanceof InvalidAccessTokenError) {
      return accessTokenChallenge(error);
    }
    throw error;
  }
}

/**
 * Handles one MCP request. Authenticates it first, so any request without a
 * valid token gets the challenge that starts authorization, then refuses
 * anything but POST, then applies the Owner's rate limit, then hands it to a
 * fresh MCP server acting for that Owner.
 *
 * The endpoint is stateless Streamable HTTP: no session id, no
 * server-to-client stream, and a JSON answer to every POST. GET (which would
 * open a stream) and DELETE (which would end a session) are refused with 405,
 * as the transport allows.
 *
 * @param request The incoming request.
 * @returns The MCP response, or a 401, 403, 405 or 429.
 */
async function handle(request: Request): Promise<Response> {
  const grant = await authenticate(request);
  if (grant instanceof Response) return grant;

  // Refused before the rate limit, so a client probing for a stream doesn't
  // use up the allowance its tool calls need.
  if (request.method !== "POST") {
    return withCors(
      Response.json(
        { error: "method_not_allowed", error_description: "Use POST." },
        { status: 405, headers: { Allow: "POST, OPTIONS" } },
      ),
    );
  }

  const throttle = limiter.take(grant.ownerId);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);

  const server = createMcpServer(grant.ownerId);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, {
      // The token itself stays here: tools need the Owner, not the credential.
      authInfo: {
        token: "",
        clientId: grant.clientId,
        scopes: grant.scopes,
        resource: new URL(mcpUrl()),
      },
    });
    return withCors(response);
  } finally {
    await server.close();
  }
}

/** `POST /api/mcp`: one JSON-RPC message or batch from an AI assistant. */
export const POST = handle;

/** `GET /api/mcp`: authenticated, then refused; the endpoint has no stream. */
export const GET = handle;

/** `DELETE /api/mcp`: authenticated, then refused; there is no session. */
export const DELETE = handle;

/**
 * `OPTIONS /api/mcp`: CORS preflight for browser-based MCP clients.
 *
 * @returns An empty 204 with the CORS headers.
 */
export function OPTIONS(): Response {
  return preflightResponse();
}
