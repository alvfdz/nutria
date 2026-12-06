/**
 * Where AI assistants find Nutria. Every URL is built from `BETTER_AUTH_URL`,
 * the public origin the Owner opens Nutria at, rather than from the request:
 * behind a reverse proxy the request may carry an internal address, and the
 * URLs must match what clients were told to use and what tokens were issued
 * for.
 */

/** Path of the MCP endpoint (`src/app/api/mcp/route.ts`). */
export const MCP_PATH = "/api/mcp";

/** Path Better Auth is mounted at; the OAuth issuer lives under it. */
export const AUTH_BASE_PATH = "/api/auth";

/** RFC 9728 well-known path of the protected-resource metadata. */
export const PROTECTED_RESOURCE_METADATA_PATH =
  "/.well-known/oauth-protected-resource";

/** RFC 8414 well-known path of the authorization-server metadata. */
export const AUTHORIZATION_SERVER_METADATA_PATH =
  "/.well-known/oauth-authorization-server";

/**
 * Reads the public origin from `BETTER_AUTH_URL`.
 *
 * @returns The origin, e.g. `https://nutria.example.com`, without a trailing
 * slash or path.
 * @throws {Error} If `BETTER_AUTH_URL` is unset or not an absolute URL.
 */
export function publicOrigin(): string {
  const value = process.env.BETTER_AUTH_URL;

  if (!value) throw new Error("BETTER_AUTH_URL is not set.");

  return new URL(value).origin;
}

/**
 * The MCP endpoint's URL, which is also the OAuth resource identifier tokens
 * are issued for.
 *
 * @returns E.g. `https://nutria.example.com/api/mcp`.
 * @throws {Error} If `BETTER_AUTH_URL` is unset or invalid.
 */
export function mcpUrl(): string {
  return `${publicOrigin()}${MCP_PATH}`;
}

/**
 * The OAuth issuer: Better Auth's base URL.
 *
 * @returns E.g. `https://nutria.example.com/api/auth`.
 * @throws {Error} If `BETTER_AUTH_URL` is unset or invalid.
 */
export function issuerUrl(): string {
  return `${publicOrigin()}${AUTH_BASE_PATH}`;
}

/**
 * Where the MCP endpoint's protected-resource metadata is served, with the
 * resource's path appended as RFC 9728 §3.1 describes. A 401 from the
 * endpoint points clients here.
 *
 * @returns E.g. `https://nutria.example.com/.well-known/oauth-protected-resource/api/mcp`.
 * @throws {Error} If `BETTER_AUTH_URL` is unset or invalid.
 */
export function protectedResourceMetadataUrl(): string {
  return `${publicOrigin()}${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`;
}
