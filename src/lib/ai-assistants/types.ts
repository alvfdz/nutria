/**
 * What a valid access token grants: who the AI assistant acts for, and which
 * Connected app it is. Every MCP tool receives the `ownerId` explicitly and
 * scopes its reads and writes by it.
 */
export type AccessGrant = {
  /** UUID of the Owner the token was issued to. */
  ownerId: string;
  /** The `client_id` of the AI assistant holding the token. */
  clientId: string;
  /** Scopes the Owner approved. */
  scopes: string[];
};

/** What the consent screen shows about the AI assistant asking for access. */
export type ConsentClient = {
  /** The `client_id` it registered under. */
  clientId: string;
  /** The name it registered with, or `null` when it gave none. */
  name: string | null;
  /** The home page it registered with, or `null` when it gave none. */
  uri: string | null;
};

/** An AI assistant the Owner approved, as the account page lists it. */
export type ConnectedApp = {
  /** The `client_id` it registered under; what Revoke names. */
  clientId: string;
  /** The name it registered with, or `null` when it gave none. */
  name: string | null;
  /** When the Owner approved it on the consent screen. */
  connectedAt: Date;
  /**
   * When it was last issued an access token, or `null` if never. Access
   * tokens last an hour and are refreshed as the assistant works, so this
   * is when it was last used, to within that hour.
   */
  lastUsedAt: Date | null;
};
