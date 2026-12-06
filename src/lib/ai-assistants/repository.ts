import "server-only";

import { getPrisma } from "@/lib/db/prisma";
import { mcpUrl } from "./endpoints";
import { InvalidAccessTokenError } from "./errors";
import { NUTRIA_SCOPE } from "./scopes";
import { hashToken } from "./tokens";
import type { AccessGrant, ConsentClient } from "./types";

/**
 * Resolves an access token presented to the MCP endpoint to the grant behind
 * it. The token is looked up by its hash in the rows Better Auth's OAuth
 * provider issued, and checked the way the provider's own introspection
 * checks it: not expired, not revoked, its client not disabled, and, when it
 * was issued in a browser session, that session still signed in. On top of
 * that it must carry the {@link NUTRIA_SCOPE} scope and, when it names its
 * audience, be meant for the MCP endpoint.
 *
 * Tokens are issued per Owner, so this is the lookup every MCP request's
 * Owner id comes from.
 *
 * @param token The token from the `Authorization` header.
 * @param now The time to check expiry against; injectable for tests.
 * @returns The Owner and Connected app the token acts for.
 * @throws {InvalidAccessTokenError} `unknown`, `expired`, `revoked` or
 * `insufficient`, as the token is.
 */
export async function findAccessGrant(
  token: string,
  now: Date = new Date(),
): Promise<AccessGrant> {
  const row = await getPrisma().oauthAccessToken.findUnique({
    where: { token: hashToken(token) },
    include: {
      client: { select: { disabled: true } },
      session: { select: { expiresAt: true } },
    },
  });

  if (!row?.userId) throw new InvalidAccessTokenError("unknown");
  if (row.revoked || row.client.disabled) {
    throw new InvalidAccessTokenError("revoked");
  }
  if (row.expiresAt <= now) throw new InvalidAccessTokenError("expired");
  if (row.sessionId && !(row.session && row.session.expiresAt > now)) {
    throw new InvalidAccessTokenError("expired");
  }
  if (row.resources.length > 0 && !row.resources.includes(mcpUrl())) {
    throw new InvalidAccessTokenError("insufficient");
  }
  if (!row.scopes.includes(NUTRIA_SCOPE)) {
    throw new InvalidAccessTokenError("insufficient");
  }

  return { ownerId: row.userId, clientId: row.clientId, scopes: row.scopes };
}

/**
 * Loads what the consent screen shows about an AI assistant. Clients belong
 * to no Owner (they register themselves before anyone signs in), so the
 * lookup is by `client_id` alone; it returns names and links only.
 *
 * @param clientId The `client_id` of the authorization request.
 * @returns The client, or `null` when no client has that id.
 */
export async function getConsentClient(
  clientId: string,
): Promise<ConsentClient | null> {
  return getPrisma().oauthClient.findUnique({
    where: { clientId },
    select: { clientId: true, name: true, uri: true },
  });
}
