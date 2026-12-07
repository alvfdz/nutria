/**
 * Why a request to the MCP endpoint carries no usable access token:
 *
 * - `missing`: no `Authorization` header, or one with another scheme;
 * - `malformed`: a Bearer header with no token or a token that cannot be one;
 * - `unknown`: a token Nutria never issued, or one deleted since;
 * - `expired`: past its expiry;
 * - `revoked`: revoked (by the Owner, a password change, or signing out of
 *   the browser session it was issued in), or its Connected app disabled;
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

/**
 * Raised when the Owner revokes a Connected app they never approved: no such
 * client, another Owner's, or one already revoked. All three look the same,
 * so revoking can't be used to learn which clients exist.
 *
 * Lives in its own module for the same reason as
 * {@link InvalidAccessTokenError}.
 */
export class ConnectedAppNotFoundError extends Error {
  /** The `client_id` that was asked for. */
  readonly clientId: string;

  /**
   * @param clientId The `client_id` that was asked for.
   */
  constructor(clientId: string) {
    super(`No Connected app ${clientId}`);
    this.name = "ConnectedAppNotFoundError";
    this.clientId = clientId;
  }
}
