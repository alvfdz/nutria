import "server-only";

import { getPrisma } from "@/lib/db/prisma";
import { mcpUrl } from "./endpoints";
import { ConnectedAppNotFoundError, InvalidAccessTokenError } from "./errors";
import { NUTRIA_SCOPE } from "./scopes";
import { hashToken } from "./tokens";
import type { AccessGrant, ConnectedApp, ConsentClient } from "./types";

/**
 * Resolves an access token presented to the MCP endpoint to the grant behind
 * it. The token is looked up by its hash in the rows Better Auth's OAuth
 * provider issued, and checked the way the provider's own introspection
 * checks it: not expired, not revoked, its client not disabled. On top of
 * that it must carry the {@link NUTRIA_SCOPE} scope and, when it names its
 * audience, be meant for the MCP endpoint.
 *
 * The browser session the token was approved in isn't checked here, but
 * signing out still reaches it: Better Auth's provider revokes that
 * session's access tokens, and the assistant carries on only with a refresh
 * token, which survives sign-out when it was granted `offline_access`.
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
    },
  });

  if (!row?.userId) throw new InvalidAccessTokenError("unknown");
  if (row.revoked || row.client.disabled) {
    throw new InvalidAccessTokenError("revoked");
  }
  if (row.expiresAt <= now) throw new InvalidAccessTokenError("expired");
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
 * A disabled client counts as missing: the provider refuses to authorize
 * it, so offering Allow would only end in an error.
 *
 * @param clientId The `client_id` of the authorization request.
 * @returns The client, or `null` when no client has that id or it is
 * disabled.
 */
export async function getConsentClient(
  clientId: string,
): Promise<ConsentClient | null> {
  const client = await getPrisma().oauthClient.findUnique({
    where: { clientId },
    select: { clientId: true, name: true, uri: true, disabled: true },
  });
  if (!client || client.disabled) return null;

  return { clientId: client.clientId, name: client.name, uri: client.uri };
}

/**
 * How long a client registration may wait for the Owner's consent before
 * {@link deleteUnconsentedClients} removes it: one day. An authorization
 * request lasts ten minutes, so a registration still unapproved a day later
 * was abandoned.
 */
export const UNCONSENTED_CLIENT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * When a Connected app was last used, counting only tokens issued since the
 * Owner last approved it: tokens from before a revoke and reconnect belong
 * to the old connection.
 *
 * @param newest The newest access token issued to it, if any.
 * @param connectedAt When the Owner last approved it.
 * @returns The token's issue time, or `null` if it predates the approval.
 */
function lastUsedSince(
  newest: { createdAt: Date } | undefined,
  connectedAt: Date,
): Date | null {
  return newest && newest.createdAt >= connectedAt ? newest.createdAt : null;
}

/**
 * Lists the Owner's Connected apps: the clients they approved on the consent
 * screen, newest first. Registrations they never approved have no consent, so
 * they never appear.
 *
 * @param userId The Owner.
 * @returns Each approved client once, with its name, when it was approved
 * and when it was last issued an access token.
 */
export async function listConnectedApps(
  userId: string,
): Promise<ConnectedApp[]> {
  const consents = await getPrisma().oauthConsent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      clientId: true,
      createdAt: true,
      client: {
        select: {
          name: true,
          accessTokens: {
            where: { userId },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { createdAt: true },
          },
        },
      },
    },
  });

  const apps = new Map<string, ConnectedApp>();
  for (const { clientId, createdAt, client } of consents) {
    if (apps.has(clientId)) continue;
    apps.set(clientId, {
      clientId,
      name: client.name,
      connectedAt: createdAt,
      lastUsedAt: lastUsedSince(client.accessTokens[0], createdAt),
    });
  }

  return [...apps.values()];
}

/**
 * Revokes one of the Owner's Connected apps: drops their consent, so the
 * assistant must show the consent screen again to reconnect, and revokes
 * every access and refresh token it holds for them, so it loses access at
 * once. Only the Owner's own consent and tokens are touched. The client's
 * registration stays, so the assistant can ask for consent again with it;
 * having had tokens, it is never swept by {@link deleteUnconsentedClients}.
 * An authorization code issued just before is refused at the token endpoint
 * by {@link revokeUnconsentedGrant}.
 *
 * @param userId The Owner.
 * @param clientId The Connected app's `client_id`.
 * @param now When the revocation happens; injectable for tests.
 * @throws {ConnectedAppNotFoundError} If the Owner has no consent for that
 * client, which includes another Owner's client.
 */
export async function revokeConnectedApp(
  userId: string,
  clientId: string,
  now: Date = new Date(),
): Promise<void> {
  await getPrisma().$transaction(async (tx) => {
    const { count } = await tx.oauthConsent.deleteMany({
      where: { userId, clientId },
    });
    if (count === 0) throw new ConnectedAppNotFoundError(clientId);

    const tokens = {
      where: { userId, clientId, revoked: null },
      data: { revoked: now },
    };
    await tx.oauthAccessToken.updateMany(tokens);
    await tx.oauthRefreshToken.updateMany(tokens);
  });
}

/**
 * Checks a grant the token endpoint has just issued against the Owner's
 * consent. Revoking drops the consent but can't reach an authorization code
 * already handed to the assistant, which the provider would still exchange;
 * this catches it: with no consent left, every token the Owner holds for
 * that client is revoked, the new ones included.
 *
 * @param accessToken The access token just issued, as sent to the client.
 * @param now When the revocation happens; injectable for tests.
 * @returns `true` if the grant had no consent and was revoked, else `false`.
 */
export async function revokeUnconsentedGrant(
  accessToken: string,
  now: Date = new Date(),
): Promise<boolean> {
  const prisma = getPrisma();
  const row = await prisma.oauthAccessToken.findUnique({
    where: { token: hashToken(accessToken) },
    select: { userId: true, clientId: true },
  });
  if (!row?.userId) return false;

  const { userId, clientId } = row;
  const consents = await prisma.oauthConsent.count({
    where: { userId, clientId },
  });
  if (consents > 0) return false;

  await prisma.$transaction(async (tx) => {
    const tokens = {
      where: { userId, clientId, revoked: null },
      data: { revoked: now },
    };
    await tx.oauthAccessToken.updateMany(tokens);
    await tx.oauthRefreshToken.updateMany(tokens);
  });

  return true;
}

/**
 * Revokes every Connected app of the Owner, as a password change does: drops
 * all their consents and revokes all their access and refresh tokens.
 *
 * @param userId The Owner.
 * @param now When the revocation happens; injectable for tests.
 * @returns How many Connected apps were revoked.
 */
export async function revokeAllConnectedApps(
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  return getPrisma().$transaction(async (tx) => {
    const { count } = await tx.oauthConsent.deleteMany({ where: { userId } });

    const tokens = { where: { userId, revoked: null }, data: { revoked: now } };
    await tx.oauthAccessToken.updateMany(tokens);
    await tx.oauthRefreshToken.updateMany(tokens);

    return count;
  });
}

/**
 * Deletes client registrations that never got anywhere: older than
 * {@link UNCONSENTED_CLIENT_TTL_MS}, with no consent and no token. Open
 * registration lets anyone add clients, so this keeps the table from
 * filling with abandoned or junk ones. Clients belong to no Owner, so the
 * query isn't scoped to one; a client any Owner approved has a consent or a
 * token and is never matched.
 *
 * @param now The time to measure age against; injectable for tests.
 * @returns How many registrations were deleted.
 */
export async function deleteUnconsentedClients(
  now: Date = new Date(),
): Promise<number> {
  const { count } = await getPrisma().oauthClient.deleteMany({
    where: {
      createdAt: { lt: new Date(now.getTime() - UNCONSENTED_CLIENT_TTL_MS) },
      consents: { none: {} },
      accessTokens: { none: {} },
      refreshTokens: { none: {} },
    },
  });

  return count;
}
