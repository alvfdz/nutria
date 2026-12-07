import "server-only";

import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";

import { mcpUrl } from "@/lib/ai-assistants/endpoints";
import {
  deleteUnconsentedClients,
  revokeAllConnectedApps,
  revokeUnconsentedGrant,
} from "@/lib/ai-assistants/repository";
import { SUPPORTED_SCOPES } from "@/lib/ai-assistants/scopes";
import { hashToken } from "@/lib/ai-assistants/tokens";
import { getPrisma } from "@/lib/db/prisma";
import { CLIENT_IP_HEADER } from "./client-ip";
import { SIGN_UP_CLOSED } from "./errors";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./limits";

/**
 * Better Auth `databaseHooks.user.create.before` hook that keeps Nutria
 * single-tenant: the first account (created from the setup screen) goes
 * through, every later sign-up is refused. It runs on the database write
 * itself, so no route to `/api/auth/sign-up/email` (the setup screen or a
 * hand-crafted request) can add a second account.
 *
 * @throws {APIError} `FORBIDDEN` with code {@link SIGN_UP_CLOSED} when an
 *   account already exists.
 */
export async function allowOnlyFirstUser(): Promise<void> {
  const existing = await getPrisma().user.count();

  if (existing > 0) {
    throw new APIError("FORBIDDEN", {
      code: SIGN_UP_CLOSED,
      message: "Sign-up is closed: this Nutria instance already has an owner.",
    });
  }
}

/** What an after hook sees of the endpoint that just ran. */
export type AfterEndpointContext = {
  /** The endpoint's path under `/api/auth`, e.g. `/change-password`. */
  path?: string;
  context: {
    /** What the endpoint returned, or the `APIError` it failed with. */
    returned?: unknown;
  };
};

/**
 * Better Auth `hooks.after` handler, run after every auth endpoint:
 *
 * - After a successful `/change-password`, revokes every Connected app of
 *   the Owner, so a suspected compromise is cleaned up in one step. A
 *   failure here fails the request, so the Owner sees it and can retry.
 * - After `/oauth2/token` issues tokens, refuses them if the Owner no longer
 *   consents to the client (see `revokeUnconsentedGrant`), so an
 *   authorization code issued just before a revoke or password change can't
 *   reconnect the assistant behind the Owner's back.
 * - After a successful `/oauth2/register`, deletes the client registrations
 *   that never got consent (see `deleteUnconsentedClients`). Registration is
 *   the only way they are added, so cleaning up there bounds them without a
 *   scheduler. A failure is logged and the registration still answered.
 *
 * @param ctx The endpoint's path and what it returned.
 * @throws {APIError} `BAD_REQUEST` with `invalid_grant` when tokens were
 * issued to a Connected app the Owner has revoked.
 * @throws {Error} If revoking the Connected apps fails.
 */
export async function afterAuthEndpoint(
  ctx: AfterEndpointContext,
): Promise<void> {
  const returned = ctx.context.returned;
  if (isAPIError(returned)) return;

  if (ctx.path === "/change-password") {
    const userId = (returned as { user?: { id?: string } } | null)?.user?.id;
    if (userId) await revokeAllConnectedApps(userId);
  } else if (ctx.path === "/oauth2/token") {
    const issued = (returned as { access_token?: unknown } | null)
      ?.access_token;
    if (typeof issued === "string" && (await revokeUnconsentedGrant(issued))) {
      throw new APIError("BAD_REQUEST", {
        error: "invalid_grant",
        error_description: "The Owner revoked this app's access.",
      });
    }
  } else if (ctx.path === "/oauth2/register") {
    try {
      await deleteUnconsentedClients();
    } catch (error) {
      console.error("Could not clean up unconsented AI assistants", error);
    }
  }
}

/** How long an AI assistant's access token works: one hour. */
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;

/**
 * How long an AI assistant's refresh token works if it goes unused: 90 days.
 * Each use rotates it and the new one gets the full 90 days again, so an
 * assistant in use stays connected and a forgotten one loses access.
 */
export const REFRESH_TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60;

/**
 * Client registrations allowed per client address and minute. Registration
 * is open (it grants nothing until the Owner consents), so this is what keeps
 * an exposed instance from being flooded with clients.
 */
export const REGISTRATION_RATE_LIMIT = { window: 60, max: 5 };

/**
 * Builds the OAuth 2.1 authorization server AI assistants sign in through
 * (docs/adr/0001-agents-sign-in-with-oauth.md): authorization code with PKCE,
 * open dynamic client registration, and the token and revocation endpoints,
 * all under `/api/auth/oauth2/*`. Its discovery metadata is served at the
 * root by `src/app/.well-known/`.
 *
 * - An assistant that isn't signed in is sent to `/login`, which hands the
 *   signed request back to the provider once the Owner signs in; it then
 *   sends the browser to `/consent`, where the Owner allows or denies it.
 * - Access tokens are opaque and stored hashed with {@link hashToken}, so the
 *   MCP endpoint can look them up (and see a revocation at once) without the
 *   JWT plugin.
 * - The one protected resource is the MCP endpoint; any client may request
 *   it, since every client is an AI assistant.
 * - Only the user-facing grants are offered: no client credentials.
 *
 * @returns The plugin, configured.
 * @throws {Error} If `BETTER_AUTH_URL` is unset or invalid.
 */
function createOAuthProvider() {
  return oauthProvider({
    loginPage: "/login",
    consentPage: "/consent",
    scopes: [...SUPPORTED_SCOPES],
    grantTypes: ["authorization_code", "refresh_token"],
    accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
    disableJwtPlugin: true,
    storeTokens: { hash: async (token) => hashToken(token) },
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    // Lets native clients that leave `application_type` out register their
    // loopback callbacks.
    clientRegistrationDefaultApplicationType: "infer",
    resources: [
      {
        identifier: mcpUrl(),
        name: "Nutria MCP endpoint",
        // Spelled out: left out, the provider stores `null`, which a Prisma
        // list column refuses.
        allowedScopes: [...SUPPORTED_SCOPES],
      },
    ],
    enforcePerClientResources: false,
    rateLimit: { register: REGISTRATION_RATE_LIMIT },
  });
}

/**
 * Builds the Better Auth instance: email and password credentials stored
 * through the Prisma adapter, and UUID ids so auth rows follow the same id
 * convention as the rest of the schema.
 *
 * The auth screens call the HTTP endpoints through `authClient` rather than
 * `auth.api.*` from server actions on purpose: Better Auth's rate limiter (on
 * by default in production, 3 sign-in attempts per 10 s) only guards the HTTP
 * router.
 *
 * `BETTER_AUTH_SECRET` (cookie signing) and `BETTER_AUTH_URL` (public origin)
 * are read from the environment by Better Auth itself.
 *
 * The OAuth provider plugin makes Nutria the authorization server AI
 * assistants sign in through (see `createOAuthProvider`).
 *
 * {@link afterAuthEndpoint} runs after every endpoint: a password change
 * revokes every Connected app, and a client registration cleans up the ones
 * never approved.
 *
 * The rate limiter keys clients by {@link CLIENT_IP_HEADER}, which the
 * container's entrypoint sets from the connection itself, never by
 * `X-Forwarded-For`, which a client can forge. Without the header (`next
 * dev`, `next start`) Better Auth uses one shared bucket in production.
 */
function createAuth() {
  return betterAuth({
    database: prismaAdapter(getPrisma(), { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
    },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    databaseHooks: {
      user: { create: { before: allowOnlyFirstUser } },
    },
    hooks: { after: createAuthMiddleware(afterAuthEndpoint) },
    plugins: [createOAuthProvider()],
  });
}

/** The configured Better Auth instance. */
export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as typeof globalThis & {
  __nutriaAuth?: Auth;
};

/**
 * Returns the shared Better Auth instance, building it on first use.
 *
 * Lazy and memoized for the same reasons as `getPrisma()`: `next build`
 * imports this module without a database, and hot reloads should reuse the
 * instance rather than rebuild it per edit.
 *
 * @returns The process-wide Better Auth instance.
 * @throws {Error} If `DATABASE_URL` or `BETTER_AUTH_URL` is unset or empty.
 */
export function getAuth(): Auth {
  globalForAuth.__nutriaAuth ??= createAuth();

  return globalForAuth.__nutriaAuth;
}
