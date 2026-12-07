import { issuerUrl, mcpUrl } from "./endpoints";
import { SUPPORTED_SCOPES } from "./scopes";

/** RFC 9728 protected-resource metadata, as Nutria publishes it. */
export type ProtectedResourceMetadata = {
  /** The MCP endpoint's URL, which tokens are issued for. */
  resource: string;
  /** Where to get tokens: Nutria's own issuer. */
  authorization_servers: string[];
  /** The scopes an AI assistant should ask for. */
  scopes_supported: string[];
  /** Tokens go in the `Authorization` header only. */
  bearer_methods_supported: string[];
  /** Name to show for the resource. */
  resource_name: string;
};

/**
 * Builds the MCP endpoint's protected-resource metadata. An AI assistant that
 * gets a 401 from the endpoint reads it to learn that Nutria itself is the
 * authorization server, and which scopes to request.
 *
 * @returns The metadata document.
 * @throws {Error} If `BETTER_AUTH_URL` is unset or invalid.
 */
export function protectedResourceMetadata(): ProtectedResourceMetadata {
  return {
    resource: mcpUrl(),
    authorization_servers: [issuerUrl()],
    scopes_supported: [...SUPPORTED_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Nutria",
  };
}

/**
 * Tells whether a well-known request names a document Nutria publishes:
 * either the bare well-known path, or the path with the resource's (or the
 * issuer's) own path appended, as RFC 9728 §3.1 and RFC 8414 §3.1 describe.
 *
 * @param segments The path segments after the well-known path.
 * @param suffix The path the document is for, e.g. `/api/mcp`.
 * @returns `true` for `[]` and for the suffix's own segments.
 */
export function isWellKnownPath(
  segments: string[] | undefined,
  suffix: string,
): boolean {
  const path = (segments ?? []).join("/");

  return path === "" || `/${path}` === suffix;
}
