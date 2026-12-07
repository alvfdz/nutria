import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  deleteUnconsentedClients,
  revokeAllConnectedApps,
  revokeUnconsentedGrant,
} from "@/lib/ai-assistants/repository";
import { hashToken } from "@/lib/ai-assistants/tokens";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  afterAuthEndpoint,
  allowOnlyFirstUser,
  getAuth,
  REFRESH_TOKEN_TTL_SECONDS,
  REGISTRATION_RATE_LIMIT,
} from "@/lib/auth/auth";
import { CLIENT_IP_HEADER } from "@/lib/auth/client-ip";
import { SIGN_UP_CLOSED } from "@/lib/auth/errors";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/limits";
import { getPrisma } from "@/lib/db/prisma";

vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));
// The real factory would validate the adapter against a live database; the
// suite only checks the options Nutria hands it.
vi.mock("better-auth", () => ({
  betterAuth: vi.fn(() => ({ handler: vi.fn() })),
}));
vi.mock("better-auth/adapters/prisma", () => ({
  prismaAdapter: vi.fn(() => "prisma-adapter"),
}));
vi.mock("@better-auth/oauth-provider", () => ({
  oauthProvider: vi.fn(() => "oauth-provider"),
}));

vi.mock("@/lib/ai-assistants/repository", () => ({
  deleteUnconsentedClients: vi.fn(),
  revokeAllConnectedApps: vi.fn(),
  revokeUnconsentedGrant: vi.fn(),
}));
// Hands the hook back as is, so the suite can check which one is wired.
vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  createAuthMiddleware: vi.fn((handler: unknown) => handler),
}));

const prisma = { user: { count: vi.fn() } };

/**
 * Builds the context Better Auth hands an after hook.
 *
 * @param path The endpoint that ran.
 * @param returned What it returned.
 */
function afterContext(path: string, returned: unknown) {
  return { path, context: { returned } } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPrisma).mockReturnValue(prisma as never);
  delete (globalThis as { __nutriaAuth?: unknown }).__nutriaAuth;
  vi.stubEnv("BETTER_AUTH_URL", "https://nutria.example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The options Nutria handed the OAuth provider plugin. */
function oauthOptions() {
  getAuth();
  return vi.mocked(oauthProvider).mock.calls[0][0];
}

describe("allowOnlyFirstUser", () => {
  test("lets the first account through", async () => {
    prisma.user.count.mockResolvedValue(0);

    await expect(allowOnlyFirstUser()).resolves.toBeUndefined();
  });

  test("refuses any account once an owner exists", async () => {
    prisma.user.count.mockResolvedValue(1);

    const error = await allowOnlyFirstUser().catch((caught) => caught);

    expect(error).toBeInstanceOf(APIError);
    expect(error.status).toBe("FORBIDDEN");
    expect(error.body.code).toBe(SIGN_UP_CLOSED);
  });
});

describe("getAuth", () => {
  test("configures email and password with the shared limits", () => {
    getAuth();

    const options = vi.mocked(betterAuth).mock.calls[0][0];
    expect(options.database).toBe("prisma-adapter");
    expect(options.emailAndPassword).toEqual({
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
    });
    expect(options.advanced?.database?.generateId).toBe("uuid");
  });

  test("guards account creation with the first-user hook", () => {
    getAuth();

    const options = vi.mocked(betterAuth).mock.calls[0][0];
    expect(options.databaseHooks?.user?.create?.before).toBe(
      allowOnlyFirstUser,
    );
  });

  test("runs the after-endpoint hook on every request", () => {
    getAuth();

    const options = vi.mocked(betterAuth).mock.calls[0][0];
    expect(options.hooks?.after).toBe(afterAuthEndpoint);
  });

  test("keys sign-in rate limiting by the entrypoint's client header", () => {
    getAuth();

    const options = vi.mocked(betterAuth).mock.calls[0][0];
    expect(options.advanced?.ipAddress).toEqual({
      ipAddressHeaders: [CLIENT_IP_HEADER],
    });
  });

  test("makes Nutria the authorization server for AI assistants", () => {
    getAuth();

    const options = vi.mocked(betterAuth).mock.calls[0][0];
    expect(options.plugins).toEqual(["oauth-provider"]);
  });

  test("builds the instance once and reuses it", () => {
    expect(getAuth()).toBe(getAuth());
    expect(betterAuth).toHaveBeenCalledTimes(1);
  });
});

describe("OAuth provider", () => {
  test("signs in on the login screen and asks on the consent screen", () => {
    expect(oauthOptions()).toMatchObject({
      loginPage: "/login",
      consentPage: "/consent",
    });
  });

  test("offers one scope, plus offline_access for a refresh token", () => {
    expect(oauthOptions().scopes).toEqual(["nutria", "offline_access"]);
  });

  test("offers the authorization code and refresh grants only", () => {
    expect(oauthOptions().grantTypes).toEqual([
      "authorization_code",
      "refresh_token",
    ]);
  });

  test("issues one-hour access tokens and 90-day refresh tokens", () => {
    expect(ACCESS_TOKEN_TTL_SECONDS).toBe(3600);
    expect(REFRESH_TOKEN_TTL_SECONDS).toBe(90 * 24 * 3600);
    expect(oauthOptions()).toMatchObject({
      accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
    });
    // Rotation on use is the provider's default, and a reused refresh token
    // revokes its whole family: nothing may turn that off.
    expect(oauthOptions().refreshTokenReuseInterval).toBeUndefined();
  });

  test("stores opaque tokens hashed the way the MCP endpoint looks them up", async () => {
    const options = oauthOptions();
    expect(options.disableJwtPlugin).toBe(true);

    const storeTokens = options.storeTokens as {
      hash: (token: string, type: string) => Promise<string>;
    };
    await expect(storeTokens.hash("abc", "access_token")).resolves.toBe(
      hashToken("abc"),
    );
  });

  test("opens dynamic client registration, rate-limited", () => {
    expect(oauthOptions()).toMatchObject({
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      rateLimit: { register: REGISTRATION_RATE_LIMIT },
    });
    expect(REGISTRATION_RATE_LIMIT).toEqual({ window: 60, max: 5 });
  });

  test("protects the MCP endpoint at the public origin", () => {
    expect(oauthOptions()).toMatchObject({
      resources: [
        {
          identifier: "https://nutria.example.com/api/mcp",
          name: "Nutria MCP endpoint",
          allowedScopes: ["nutria", "offline_access"],
        },
      ],
      enforcePerClientResources: false,
    });
  });
});

describe("afterAuthEndpoint", () => {
  test("revokes every Connected app once the password has changed", async () => {
    await afterAuthEndpoint(
      afterContext("/change-password", {
        token: null,
        user: { id: "user-1" },
      }),
    );

    expect(revokeAllConnectedApps).toHaveBeenCalledWith("user-1");
  });

  test("leaves Connected apps alone when the password change failed", async () => {
    await afterAuthEndpoint(
      afterContext(
        "/change-password",
        new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD" }),
      ),
    );

    expect(revokeAllConnectedApps).not.toHaveBeenCalled();
  });

  test("ignores a password change that names no user", async () => {
    await afterAuthEndpoint(afterContext("/change-password", null));

    expect(revokeAllConnectedApps).not.toHaveBeenCalled();
  });

  test("cleans up abandoned registrations when a client registers", async () => {
    await afterAuthEndpoint(
      afterContext("/oauth2/register", { client_id: "new" }),
    );

    expect(deleteUnconsentedClients).toHaveBeenCalledTimes(1);
  });

  test("still answers the registration if the cleanup fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(deleteUnconsentedClients).mockRejectedValue(new Error("down"));

    await expect(
      afterAuthEndpoint(afterContext("/oauth2/register", { client_id: "new" })),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test("skips the cleanup when the registration was refused", async () => {
    await afterAuthEndpoint(
      afterContext("/oauth2/register", new APIError("TOO_MANY_REQUESTS")),
    );

    expect(deleteUnconsentedClients).not.toHaveBeenCalled();
  });

  test("lets tokens through while the Owner still consents", async () => {
    vi.mocked(revokeUnconsentedGrant).mockResolvedValue(false);

    await expect(
      afterAuthEndpoint(
        afterContext("/oauth2/token", { access_token: "issued" }),
      ),
    ).resolves.toBeUndefined();
    expect(revokeUnconsentedGrant).toHaveBeenCalledWith("issued");
  });

  test("refuses tokens issued after the Connected app was revoked", async () => {
    vi.mocked(revokeUnconsentedGrant).mockResolvedValue(true);

    const error = await afterAuthEndpoint(
      afterContext("/oauth2/token", { access_token: "issued" }),
    ).catch((caught) => caught);

    expect(error).toBeInstanceOf(APIError);
    expect(error.status).toBe("BAD_REQUEST");
    expect(error.body).toMatchObject({ error: "invalid_grant" });
  });

  test("skips the check when no token was issued", async () => {
    await afterAuthEndpoint(
      afterContext("/oauth2/token", new APIError("BAD_REQUEST")),
    );
    await afterAuthEndpoint(afterContext("/oauth2/token", { error: "x" }));

    expect(revokeUnconsentedGrant).not.toHaveBeenCalled();
  });

  test("does nothing after other endpoints", async () => {
    await afterAuthEndpoint(
      afterContext("/sign-in/email", { user: { id: "user-1" } }),
    );

    expect(revokeAllConnectedApps).not.toHaveBeenCalled();
    expect(deleteUnconsentedClients).not.toHaveBeenCalled();
  });
});
