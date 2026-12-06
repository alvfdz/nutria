import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { InvalidAccessTokenError } from "@/lib/ai-assistants/errors";
import {
  findAccessGrant,
  getConsentClient,
} from "@/lib/ai-assistants/repository";
import { hashToken } from "@/lib/ai-assistants/tokens";
import { getPrisma } from "@/lib/db/prisma";
import { testUser } from "@test/factories";

vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));

const prisma = {
  oauthAccessToken: { findUnique: vi.fn() },
  oauthClient: { findUnique: vi.fn() },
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
    session: null,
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
        session: { select: { expiresAt: true } },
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

  test("accepts a token whose browser session is still signed in", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ sessionId: "session-1", session: { expiresAt: LATER } }),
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

  test("refuses a token whose browser session has ended", async () => {
    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ sessionId: "session-1", session: { expiresAt: EARLIER } }),
    );
    expect(await refusal()).toBe("expired");

    prisma.oauthAccessToken.findUnique.mockResolvedValue(
      tokenRow({ sessionId: "session-1", session: null }),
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
    prisma.oauthClient.findUnique.mockResolvedValue(client);

    await expect(getConsentClient("client-1")).resolves.toEqual(client);
    expect(prisma.oauthClient.findUnique).toHaveBeenCalledWith({
      where: { clientId: "client-1" },
      select: { clientId: true, name: true, uri: true },
    });
  });

  test("returns null for an unknown client", async () => {
    prisma.oauthClient.findUnique.mockResolvedValue(null);

    await expect(getConsentClient("nope")).resolves.toBeNull();
  });
});
