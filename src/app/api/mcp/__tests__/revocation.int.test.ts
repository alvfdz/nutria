import { beforeEach, describe, expect, test } from "vitest";

import { mcpUrl } from "@/lib/ai-assistants/endpoints";
import {
  listConnectedApps,
  revokeConnectedApp,
} from "@/lib/ai-assistants/repository";
import { getPrisma } from "@/lib/db/prisma";
import { saveGoals } from "@/lib/goals/repository";
import { goalsDefaults } from "@test/factories";
import {
  connectClient,
  ownerCredentials,
  postAuth,
  refreshTokens,
  signUpOwner,
  type ConnectedClient,
} from "@test/integration/auth";
import { raceAgainst } from "@test/integration/database";
import { POST } from "../route";

let userId: string;
let cookie: string;
let claude: ConnectedClient;
let codex: ConnectedClient;

beforeEach(async () => {
  ({ userId, cookie } = await signUpOwner());
  claude = await connectClient(cookie, "Claude");
  codex = await connectClient(cookie, "Codex");
});

/**
 * Calls `get_budget` on the MCP endpoint.
 *
 * @param accessToken The Bearer token.
 */
function getBudget(accessToken: string) {
  return POST(
    new Request(mcpUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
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

/** The names of the Owner's Connected apps, in alphabetical order. */
async function connectedNames() {
  return (await listConnectedApps(userId)).map(({ name }) => name).toSorted();
}

describe("a Connected app", () => {
  test("reads the Owner's data with the tokens it was issued", async () => {
    await saveGoals(userId, { ...goalsDefaults, calories: 2345 });

    const response = await getBudget(claude.accessToken);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("2345");
    expect(await connectedNames()).toEqual(["Claude", "Codex"]);
  });

  test("gets new tokens with its refresh token, and can use them", async () => {
    const response = await refreshTokens(claude);

    expect(response.status).toBe(200);
    const { access_token: renewed } = await response.json();
    expect(renewed).not.toBe(claude.accessToken);
    expect((await getBudget(renewed)).status).toBe(200);
  });

  test("is cut off when revoked, and the Owner's other app isn't", async () => {
    await revokeConnectedApp(userId, claude.clientId);

    const response = await getBudget(claude.accessToken);
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      'error="invalid_token"',
    );
    await expect(response.json()).resolves.toMatchObject({
      error_description: "The access token has been revoked.",
    });
    expect((await refreshTokens(claude)).status).toBe(400);

    expect((await getBudget(codex.accessToken)).status).toBe(200);
    expect(await connectedNames()).toEqual(["Codex"]);
  });

  test("gets no new tokens when it is revoked while asking for them", async () => {
    const { clientId } = claude;

    // What `revokeConnectedApp` writes.
    const result = await raceAgainst(
      async (tx) => {
        const tokens = {
          where: { userId, clientId, revoked: null },
          data: { revoked: new Date() },
        };
        await tx.oauthConsent.deleteMany({ where: { userId, clientId } });
        await tx.oauthAccessToken.updateMany(tokens);
        await tx.oauthRefreshToken.updateMany(tokens);
      },
      () => refreshTokens(claude),
    );

    expect(result).toMatchObject({
      status: "fulfilled",
      value: { status: 400 },
    });
    expect(
      await getPrisma().oauthAccessToken.count({
        where: { clientId, revoked: null },
      }),
    ).toBe(0);
    expect(
      await getPrisma().oauthRefreshToken.count({
        where: { clientId, revoked: null },
      }),
    ).toBe(0);
  });

  test("is cut off with all the others when the password changes", async () => {
    const response = await postAuth(
      "/change-password",
      {
        currentPassword: ownerCredentials.password,
        newPassword: "a different long password",
        revokeOtherSessions: true,
      },
      cookie,
    );

    expect(response.status).toBe(200);
    for (const client of [claude, codex]) {
      expect((await getBudget(client.accessToken)).status).toBe(401);
      expect((await refreshTokens(client)).status).toBe(400);
    }
    expect(await connectedNames()).toEqual([]);
  });
});
