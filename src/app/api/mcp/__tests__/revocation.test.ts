import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  revokeAllConnectedApps,
  revokeConnectedApp,
} from "@/lib/ai-assistants/repository";
import { hashToken } from "@/lib/ai-assistants/tokens";
import { getPrisma } from "@/lib/db/prisma";
import { getGoals } from "@/lib/goals/repository";
import { POST } from "../route";

vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));
vi.mock("@/lib/goals/repository", () => ({ getGoals: vi.fn() }));

const OWNER = "owner-1";
const OTHER_OWNER = "owner-2";

type Row = {
  token: string;
  clientId: string;
  userId: string;
  revoked: Date | null;
};

/**
 * A database of tokens and consents, held in memory: just enough of Prisma
 * for the MCP endpoint to look tokens up and for revocation to write.
 */
function memoryDatabase() {
  const accessTokens: Row[] = [];
  const refreshTokens: Row[] = [];
  let consents: { clientId: string; userId: string }[] = [];

  /** Matches a row against a `where` of plain equalities. */
  const matches = (row: object, where: Record<string, unknown>) =>
    Object.entries(where).every(
      ([key, value]) => (row as Record<string, unknown>)[key] === value,
    );

  /** `updateMany` over one table. */
  const updateMany =
    (rows: Row[]) =>
    async ({
      where,
      data,
    }: {
      where: Record<string, unknown>;
      data: Partial<Row>;
    }) => {
      const hit = rows.filter((row) => matches(row, where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    };

  const client = {
    oauthAccessToken: {
      findUnique: async ({ where }: { where: { token: string } }) => {
        const row = accessTokens.find((r) => r.token === where.token);
        return row
          ? {
              ...row,
              resources: [],
              scopes: ["nutria"],
              expiresAt: new Date(Date.now() + 60_000),
              client: { disabled: false },
            }
          : null;
      },
      updateMany: updateMany(accessTokens),
    },
    oauthRefreshToken: { updateMany: updateMany(refreshTokens) },
    oauthConsent: {
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        const before = consents.length;
        consents = consents.filter((row) => !matches(row, where));
        return { count: before - consents.length };
      },
    },
  };

  return {
    prisma: {
      ...client,
      $transaction: async (callback: (tx: typeof client) => unknown) =>
        callback(client),
    },
    /** Connects `clientId` for `userId`, holding the access token `token`. */
    connect(userId: string, clientId: string, token: string) {
      consents.push({ clientId, userId });
      accessTokens.push({
        token: hashToken(token),
        clientId,
        userId,
        revoked: null,
      });
      refreshTokens.push({
        token: hashToken(`${token}-refresh`),
        clientId,
        userId,
        revoked: null,
      });
    },
  };
}

/**
 * Calls `get_budget` on the MCP endpoint with a token.
 *
 * @param token The Bearer token.
 */
function callWith(token: string) {
  return POST(
    new Request("https://nutria.example.com/api/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Mcp-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_budget", arguments: {} },
      }),
    }),
  );
}

let db: ReturnType<typeof memoryDatabase>;

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_URL", "https://nutria.example.com");
  db = memoryDatabase();
  vi.mocked(getPrisma).mockReturnValue(db.prisma as never);
  vi.mocked(getGoals).mockResolvedValue(null);
  db.connect(OWNER, "claude", "claude-token");
  db.connect(OWNER, "codex", "codex-token");
  db.connect(OTHER_OWNER, "claude", "other-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a revoked Connected app at the MCP endpoint", () => {
  test("works until revoked, then gets 401", async () => {
    expect((await callWith("claude-token")).status).toBe(200);

    await revokeConnectedApp(OWNER, "claude");

    const response = await callWith("claude-token");
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      'error="invalid_token"',
    );
    await expect(response.json()).resolves.toMatchObject({
      error_description: "The access token has been revoked.",
    });
  });

  test("revoking one app leaves the Owner's others and another Owner's alone", async () => {
    await revokeConnectedApp(OWNER, "claude");

    expect((await callWith("codex-token")).status).toBe(200);
    expect((await callWith("other-token")).status).toBe(200);
  });

  test("a password change cuts off all of the Owner's apps, and only theirs", async () => {
    await expect(revokeAllConnectedApps(OWNER)).resolves.toBe(2);

    expect((await callWith("claude-token")).status).toBe(401);
    expect((await callWith("codex-token")).status).toBe(401);
    expect((await callWith("other-token")).status).toBe(200);
  });
});
