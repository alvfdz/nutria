import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  ConnectedAppNotFoundError,
  InvalidAccessTokenError,
} from "@/lib/ai-assistants/errors";
import {
  deleteUnconsentedClients,
  findAccessGrant,
  getConsentClient,
  listConnectedApps,
  revokeAllConnectedApps,
  revokeConnectedApp,
  revokeUnconsentedGrant,
  UNCONSENTED_CLIENT_TTL_MS,
} from "@/lib/ai-assistants/repository";
import { hashToken } from "@/lib/ai-assistants/tokens";
import { getPrisma } from "@/lib/db/prisma";
import { testUser } from "@test/factories";

vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));

/** The clients the revoke transactions hand to their callback. */
const tx = {
  oauthConsent: { deleteMany: vi.fn() },
  oauthAccessToken: { updateMany: vi.fn() },
  oauthRefreshToken: { updateMany: vi.fn() },
};

const prisma = {
  oauthAccessToken: { findUnique: vi.fn() },
  oauthClient: { findUnique: vi.fn(), deleteMany: vi.fn() },
  oauthConsent: { findMany: vi.fn(), count: vi.fn() },
  $transaction: vi.fn(),
};

const NOW = new Date("2026-12-06T12:00:00.000Z");
const LATER = new Date("2026-12-06T13:00:00.000Z");
const EARLIER = new Date("2026-12-06T11:00:00.000Z");
const MCP_URL = "https://nutria.example.com/api/mcp";

/**
 * Builds the access-token row the lookup reads, valid by default.
 *
 * @param overrides Fields to change.
 */
function tokenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "token-1",
    token: hashToken("the-token"),
    clientId: "client-1",
    userId: testUser.id,
    sessionId: null,
    resources: [MCP_URL],
    scopes: ["nutria", "offline_access"],
    expiresAt: LATER,
    revoked: null,
    client: { disabled: false },
    ...overrides,
  };
}

/**
 * Runs `findAccessGrant` and returns the reason it refused the token.
 */
async function refusal() {
  const error = await findAccessGrant("the-token", NOW).catch((e) => e);
  expect(error).toBeInstanceOf(InvalidAccessTokenError);
  return (error as InvalidAccessTokenError).reason;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPrisma).mockReturnValue(prisma as never);
  prisma.$transaction.mockImplementation(
    async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
  );
  tx.oauthConsent.deleteMany.mockResolvedValue({ count: 1 });
  tx.oauthAccessToken.updateMany.mockResolvedValue({ count: 0 });
  tx.oauthRefreshToken.updateMany.mockResolvedValue({ count: 0 });
  vi.stubEnv("BETTER_AUTH_URL", "https://nutria.example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("findAccessGrant", () => {
  test("resolves a valid token to its Owner and client", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(tokenRow());

    await expect(findAccessGrant("the-token", NOW)).resolves.toEqual({
      ownerId: testUser.id,
      clientId: "client-1",
      scopes: ["nutria", "offline_access"],
    });
  });

  test("looks the token up by its hash, never in the clear", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(tokenRow());

    await findAccessGrant("the-token", NOW);

    expect(prisma.oauthAccessToken.findUnique).toHaveBeenCalledWith({
      where: { token: hashToken("the-token") },
      include: {
        client: { select: { disabled: true } },
      },
    });
  });

  test("accepts a token that names no audience", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ resources: [] }),
    );

    await expect(findAccessGrant("the-token", NOW)).resolves.toMatchObject({
      ownerId: testUser.id,
    });
  });

  test("accepts a token whose browser session has ended", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ sessionId: "session-1" }),
    );

    await expect(findAccessGrant("the-token", NOW)).resolves.toMatchObject({
      ownerId: testUser.id,
    });
  });

  test("refuses a token it never issued", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(null);

    expect(await refusal()).toBe("unknown");
  });

  test("refuses a token that acts for no Owner", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ userId: null }),
    );

    expect(await refusal()).toBe("unknown");
  });

  test("refuses a revoked token", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ revoked: EARLIER }),
    );

    expect(await refusal()).toBe("revoked");
  });

  test("refuses a token of a disabled client", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ client: { disabled: true } }),
    );

    expect(await refusal()).toBe("revoked");
  });

  test("refuses an expired token, including at the exact expiry", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ expiresAt: EARLIER }),
    );
    expect(await refusal()).toBe("expired");

    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ expiresAt: NOW }),
    );
    expect(await refusal()).toBe("expired");
  });

  test("refuses a token meant for another resource", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ resources: ["https://elsewhere.example.com/api/mcp"] }),
    );

    expect(await refusal()).toBe("insufficient");
  });

  test("refuses a token without the nutria scope", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ scopes: ["offline_access"] }),
    );

    expect(await refusal()).toBe("insufficient");
  });
});

describe("getConsentClient", () => {
  test("loads the client's name and home page by client_id", async () => {
    const client = {
      clientId: "client-1",
      name: "Claude",
      uri: "https://claude.ai",
    };
    prisma.oauthClient.findUnique.mockResolvedValue({
      ...client,
      disabled: false,
    });

    await expect(getConsentClient("client-1")).resolves.toEqual(client);
    expect(prisma.oauthClient.findUnique).toHaveBeenCalledWith({
      where: { clientId: "client-1" },
      select: { clientId: true, name: true, uri: true, disabled: true },
    });
  });

  test("treats a client whose disabled flag is unset as enabled", async () => {
    prisma.oauthClient.findUnique.mockResolvedValue({
      clientId: "client-1",
      name: "Claude",
      uri: null,
      disabled: null,
    });

    await expect(getConsentClient("client-1")).resolves.toEqual({
      clientId: "client-1",
      name: "Claude",
      uri: null,
    });
  });

  test("returns null for a disabled client, which could not connect anyway", async () => {
    prisma.oauthClient.findUnique.mockResolvedValue({
      clientId: "client-1",
      name: "Claude",
      uri: null,
      disabled: true,
    });

    await expect(getConsentClient("client-1")).resolves.toBeNull();
  });

  test("returns null for an unknown client", async () => {
    prisma.oauthClient.findUnique.mockResolvedValue(null);

    await expect(getConsentClient("nope")).resolves.toBeNull();
  });
});

describe("listConnectedApps", () => {
  test("lists the Owner's consented clients with when they were connected and last used", async () => {
    prisma.oauthConsent.findMany.mockResolvedValue([
      {
        clientId: "client-1",
        createdAt: EARLIER,
        client: { name: "Claude", accessTokens: [{ createdAt: NOW }] },
      },
      {
        clientId: "client-2",
        createdAt: EARLIER,
        client: { name: null, accessTokens: [] },
      },
    ]);

    await expect(listConnectedApps(testUser.id)).resolves.toEqual([
      {
        clientId: "client-1",
        name: "Claude",
        connectedAt: EARLIER,
        lastUsedAt: NOW,
      },
      {
        clientId: "client-2",
        name: null,
        connectedAt: EARLIER,
        lastUsedAt: null,
      },
    ]);
  });

  test("reads only the Owner's consents and tokens, newest connection first", async () => {
    prisma.oauthConsent.findMany.mockResolvedValue([]);

    await expect(listConnectedApps(testUser.id)).resolves.toEqual([]);
    expect(prisma.oauthConsent.findMany).toHaveBeenCalledWith({
      where: { userId: testUser.id },
      orderBy: { createdAt: "desc" },
      select: {
        clientId: true,
        createdAt: true,
        client: {
          select: {
            name: true,
            accessTokens: {
              where: { userId: testUser.id },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { createdAt: true },
            },
          },
        },
      },
    });
  });

  test("lists a client once even if the Owner consented to it twice", async () => {
    prisma.oauthConsent.findMany.mockResolvedValue([
      {
        clientId: "client-1",
        createdAt: NOW,
        client: { name: "Claude", accessTokens: [] },
      },
      {
        clientId: "client-1",
        createdAt: EARLIER,
        client: { name: "Claude", accessTokens: [] },
      },
    ]);

    const apps = await listConnectedApps(testUser.id);

    expect(apps).toHaveLength(1);
    expect(apps[0].connectedAt).toBe(NOW);
  });
});

describe("listConnectedApps after a reconnection", () => {
  test("ignores tokens from before the current consent", async () => {
    prisma.oauthConsent.findMany.mockResolvedValue([
      {
        clientId: "client-1",
        createdAt: NOW,
        client: { name: "Claude", accessTokens: [{ createdAt: EARLIER }] },
      },
    ]);

    const [app] = await listConnectedApps(testUser.id);

    expect(app.lastUsedAt).toBeNull();
  });
});

describe("revokeUnconsentedGrant", () => {
  test("leaves a grant the Owner still consents to alone", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(tokenRow());
    prisma.oauthConsent.count.mockResolvedValue(1);

    await expect(revokeUnconsentedGrant("the-token", NOW)).resolves.toBe(false);
    expect(prisma.oauthConsent.count).toHaveBeenCalledWith({
      where: { userId: testUser.id, clientId: "client-1" },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test("revokes a grant issued after its consent was withdrawn", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(tokenRow());
    prisma.oauthConsent.count.mockResolvedValue(0);

    await expect(revokeUnconsentedGrant("the-token", NOW)).resolves.toBe(true);
    expect(prisma.oauthAccessToken.findUnique).toHaveBeenCalledWith({
      where: { token: hashToken("the-token") },
      select: { userId: true, clientId: true },
    });
    for (const model of [tx.oauthAccessToken, tx.oauthRefreshToken]) {
      expect(model.updateMany).toHaveBeenCalledWith({
        where: { userId: testUser.id, clientId: "client-1", revoked: null },
        data: { revoked: NOW },
      });
    }
  });

  test("ignores a token it can't find or that acts for no Owner", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(null);
    await expect(revokeUnconsentedGrant("the-token", NOW)).resolves.toBe(false);

    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ userId: null }),
    );
    await expect(revokeUnconsentedGrant("the-token", NOW)).resolves.toBe(false);
    expect(prisma.oauthConsent.count).not.toHaveBeenCalled();
  });
});

describe("revokeConnectedApp", () => {
  test("drops the Owner's consent and revokes their tokens for that client, in one transaction", async () => {
    await revokeConnectedApp(testUser.id, "client-1", NOW);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.oauthConsent.deleteMany).toHaveBeenCalledWith({
      where: { userId: testUser.id, clientId: "client-1" },
    });
    for (const model of [tx.oauthAccessToken, tx.oauthRefreshToken]) {
      expect(model.updateMany).toHaveBeenCalledWith({
        where: { userId: testUser.id, clientId: "client-1", revoked: null },
        data: { revoked: NOW },
      });
    }
  });

  test("refuses a client the Owner never consented to, touching no token", async () => {
    tx.oauthConsent.deleteMany.mockResolvedValue({ count: 0 });

    await expect(
      revokeConnectedApp(testUser.id, "someone-elses", NOW),
    ).rejects.toBeInstanceOf(ConnectedAppNotFoundError);
    expect(tx.oauthAccessToken.updateMany).not.toHaveBeenCalled();
    expect(tx.oauthRefreshToken.updateMany).not.toHaveBeenCalled();
  });
});

describe("revokeAllConnectedApps", () => {
  test("drops every consent of the Owner and revokes all their tokens", async () => {
    tx.oauthConsent.deleteMany.mockResolvedValue({ count: 2 });

    await expect(revokeAllConnectedApps(testUser.id, NOW)).resolves.toBe(2);
    expect(tx.oauthConsent.deleteMany).toHaveBeenCalledWith({
      where: { userId: testUser.id },
    });
    for (const model of [tx.oauthAccessToken, tx.oauthRefreshToken]) {
      expect(model.updateMany).toHaveBeenCalledWith({
        where: { userId: testUser.id, revoked: null },
        data: { revoked: NOW },
      });
    }
  });

  test("revokes stray tokens even with no consent left", async () => {
    tx.oauthConsent.deleteMany.mockResolvedValue({ count: 0 });

    await expect(revokeAllConnectedApps(testUser.id, NOW)).resolves.toBe(0);
    expect(tx.oauthAccessToken.updateMany).toHaveBeenCalled();
    expect(tx.oauthRefreshToken.updateMany).toHaveBeenCalled();
  });
});

describe("deleteUnconsentedClients", () => {
  test("deletes old registrations that never got consent or a token", async () => {
    prisma.oauthClient.deleteMany.mockResolvedValue({ count: 3 });

    await expect(deleteUnconsentedClients(NOW)).resolves.toBe(3);
    expect(prisma.oauthClient.deleteMany).toHaveBeenCalledWith({
      where: {
        createdAt: { lt: new Date(NOW.getTime() - UNCONSENTED_CLIENT_TTL_MS) },
        consents: { none: {} },
        accessTokens: { none: {} },
        refreshTokens: { none: {} },
      },
    });
  });

  test("gives an unconsented registration a day to be approved", () => {
    expect(UNCONSENTED_CLIENT_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });
});
