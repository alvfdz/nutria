/**
 * Why a request to the MCP endpoint carries no usable access token:
 *
 * - `missing`: no `Authorization` header, or one with another scheme;
 * - `malformed`: a Bearer header with no token or a token that cannot be one;
 * - `unknown`: a token Nutria never issued, or one deleted since;
 * - `expired`: past its expiry, or issued in a browser session that ended;
 * - `revoked`: revoked, or its Connected app disabled;
 * - `insufficient`: valid, but not for the MCP endpoint or without its scope.
 */
export type InvalidAccessTokenReason =
  "missing" | "malformed" | "unknown" | "expired" | "revoked" | "insufficient";

/**
 * Raised when a request to the MCP endpoint has no valid access token. The
 * route answers it with a 401 that points the AI assistant at the
 * protected-resource metadata, so it can start (or restart) authorization.
 *
 * Lives in its own module so the route and its tests can import it without
 * the `server-only` repository.
 */
export class InvalidAccessTokenError extends Error {
  /** What was wrong with the token. */
  readonly reason: InvalidAccessTokenReason;

  /**
   * @param reason What was wrong with the token.
   */
  constructor(reason: InvalidAccessTokenReason) {
    super(`Invalid access token: ${reason}`);
    this.name = "InvalidAccessTokenError";
    this.reason = reason;
  }
}
