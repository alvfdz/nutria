import { protectedResourceMetadataUrl } from "./endpoints";
import type { InvalidAccessTokenError } from "./errors";
import { SUPPORTED_SCOPES } from "./scopes";

/**
 * Requests one Owner's AI assistants may make to the MCP endpoint per
 * minute, all of them together. A conversation calls a few tools at a time;
 * this only stops a runaway loop.
 */
export const MCP_RATE_LIMIT_PER_MIN = 120;

/** How each refused token is described to the AI assistant. */
const TOKEN_PROBLEMS = {
  malformed: "The access token is malformed.",
  unknown: "The access token is not recognized.",
  expired: "The access token has expired.",
  revoked: "The access token has been revoked.",
} as const;

/**
 * CORS headers for the endpoints AI assistants call: the MCP endpoint and
 * the discovery metadata. Browser-based MCP clients (such as the MCP
 * Inspector) call them from another origin. Any origin may: they read no
 * cookie, and every request authenticates with its own Bearer token.
 */
export const CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers":
    "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

/**
 * Adds {@link CORS_HEADERS} to a response.
 *
 * @param response The response to send.
 * @returns A copy of the response carrying the CORS headers.
 */
export function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS_HEADERS)) {
    headers.set(name, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Answers a CORS preflight.
 *
 * @returns An empty 204 carrying {@link CORS_HEADERS}.
 */
export function preflightResponse(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * Quotes a value for a `WWW-Authenticate` parameter (RFC 9110 §5.6.4).
 *
 * @param value The parameter's value.
 * @returns The value in double quotes, with quotes and backslashes escaped.
 */
function quoted(value: string): string {
  return `"${value.replace(/[\\"]/g, "\\$&")}"`;
}

/**
 * Builds the answer to a request with no usable access token: RFC 6750's
 * Bearer challenge, pointing at the protected-resource metadata (RFC 9728
 * §5.1) so the AI assistant can find where to sign in, and naming the scopes
 * to ask for.
 *
 * - No token: 401 with the bare challenge (RFC 6750 §3.1 says to leave the
 *   error out when the request carried no credentials).
 * - A token that is malformed, unknown, expired or revoked: 401 with
 *   `invalid_token`, so the client refreshes or signs in again.
 * - A valid token without the MCP endpoint's scope or audience: 403 with
 *   `insufficient_scope`.
 *
 * @param error Why the request was refused.
 * @returns The JSON error response, with the challenge and CORS headers.
 * @throws {Error} If `BETTER_AUTH_URL` is unset or invalid.
 */
export function accessTokenChallenge(error: InvalidAccessTokenError): Response {
  const params = [
    `resource_metadata=${quoted(protectedResourceMetadataUrl())}`,
    `scope=${quoted(SUPPORTED_SCOPES.join(" "))}`,
  ];
  let status = 401;
  let body: { error: string; error_description: string };

  switch (error.reason) {
    case "missing":
      body = {
        error: "invalid_request",
        error_description: "Sign in to Nutria to use this endpoint.",
      };
      break;
    case "insufficient":
      status = 403;
      body = {
        error: "insufficient_scope",
        error_description: "The access token is not for Nutria's MCP endpoint.",
      };
      params.unshift(`error=${quoted(body.error)}`);
      break;
    default:
      body = {
        error: "invalid_token",
        error_description: TOKEN_PROBLEMS[error.reason],
      };
      params.unshift(`error=${quoted(body.error)}`);
  }

  return withCors(
    Response.json(body, {
      status,
      headers: {
        "WWW-Authenticate": `Bearer ${params.join(", ")}`,
        "Cache-Control": "no-store",
      },
    }),
  );
}

/**
 * Answers a request from an Owner over their allowance.
 *
 * @param retryAfterSeconds How long until the next request would be allowed.
 * @returns A 429 with `Retry-After` and CORS headers.
 */
export function rateLimitedResponse(retryAfterSeconds: number): Response {
  return withCors(
    Response.json(
      {
        error: "rate_limited",
        error_description:
          "Too many requests. Please wait a moment and try again.",
      },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
    ),
  );
}
