import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { InvalidAccessTokenError } from "@/lib/ai-assistants/errors";
import { MCP_RATE_LIMIT_PER_MIN } from "@/lib/ai-assistants/http";
import { findAccessGrant } from "@/lib/ai-assistants/repository";
import { getGoals } from "@/lib/goals/repository";
import { makeGoals, testUser } from "@test/factories";
import { DELETE, GET, OPTIONS, POST } from "../route";

vi.mock("@/lib/ai-assistants/repository", () => ({
  findAccessGrant: vi.fn(),
}));
vi.mock("@/lib/goals/repository", () => ({ getGoals: vi.fn() }));

const URL = "https://nutria.example.com/api/mcp";
const METADATA =
  "https://nutria.example.com/.well-known/oauth-protected-resource/api/mcp";

/**
 * Builds a JSON-RPC request to the endpoint.
 *
 * @param body The JSON-RPC message.
 * @param authorization The `Authorization` header, if any.
 * @param method The HTTP method.
 */
function mcpRequest(
  body: unknown,
  authorization: string | null = "Bearer valid-token",
  method = "POST",
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "Mcp-Protocol-Version": "2025-06-18",
  });
  if (authorization !== null) headers.set("Authorization", authorization);

  return new Request(URL, {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}

/** A `tools/call` for `get_budget`. */
const callGetBudget = {
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name: "get_budget", arguments: {} },
};

/**
 * Grants a request as `ownerId`.
 *
 * @param ownerId The Owner the token acts for.
 */
function grantAs(ownerId: string) {
  vi.mocked(findAccessGrant).mockResolvedValue({
    ownerId,
    clientId: "client-1",
    scopes: ["nutria", "offline_access"],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("BETTER_AUTH_URL", "https://nutria.example.com");
  grantAs(testUser.id);
  vi.mocked(getGoals).mockResolvedValue(makeGoals());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("/api/mcp without a valid token", () => {
  test("challenges a request with no token, pointing at the metadata", async () => {
    const response = await POST(mcpRequest(callGetBudget, null));

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe(
      `Bearer resource_metadata="${METADATA}", scope="nutria offline_access"`,
    );
    expect(response.headers.get("Access-Control-Expose-Headers")).toContain(
      "WWW-Authenticate",
    );
    expect(findAccessGrant).not.toHaveBeenCalled();
    expect(getGoals).not.toHaveBeenCalled();
  });

  test("challenges a malformed token as invalid", async () => {
    const response = await POST(
      mcpRequest(callGetBudget, "Bearer not a token"),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe(
      `Bearer error="invalid_token", resource_metadata="${METADATA}", scope="nutria offline_access"`,
    );
    expect(await response.json()).toEqual({
      error: "invalid_token",
      error_description: "The access token is malformed.",
    });
    expect(findAccessGrant).not.toHaveBeenCalled();
  });

  test.each([
    ["unknown", "The access token is not recognized."],
    ["expired", "The access token has expired."],
    ["revoked", "The access token has been revoked."],
  ] as const)("challenges an %s token as invalid", async (reason, message) => {
    vi.mocked(findAccessGrant).mockRejectedValue(
      new InvalidAccessTokenError(reason),
    );

    const response = await POST(mcpRequest(callGetBudget));

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      'error="invalid_token"',
    );
    expect(response.headers.get("WWW-Authenticate")).toContain(
      `resource_metadata="${METADATA}"`,
    );
    expect(await response.json()).toEqual({
      error: "invalid_token",
      error_description: message,
    });
    expect(findAccessGrant).toHaveBeenCalledWith("valid-token");
    expect(getGoals).not.toHaveBeenCalled();
  });

  test("answers a token for something else with insufficient_scope", async () => {
    vi.mocked(findAccessGrant).mockRejectedValue(
      new InvalidAccessTokenError("insufficient"),
    );

    const response = await POST(mcpRequest(callGetBudget));

    expect(response.status).toBe(403);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      'error="insufficient_scope"',
    );
  });

  test("challenges GET and DELETE too, before refusing them", async () => {
    for (const handler of [GET, DELETE]) {
      const response = await handler(mcpRequest(undefined, null, "GET"));
      expect(response.status).toBe(401);
    }
  });

  test("lets an unexpected failure through", async () => {
    vi.mocked(findAccessGrant).mockRejectedValue(new Error("database down"));

    await expect(POST(mcpRequest(callGetBudget))).rejects.toThrow(
      "database down",
    );
  });
});

describe("/api/mcp with a valid token", () => {
  test("initializes a stateless session", async () => {
    const response = await POST(
      mcpRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Mcp-Session-Id")).toBeNull();
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const body = await response.json();
    expect(body.result.serverInfo.name).toBe("nutria");
    expect(body.result.capabilities.tools).toBeDefined();
  });

  test("calls tools as the Owner the token was issued to", async () => {
    grantAs("user-2");

    const response = await POST(mcpRequest(callGetBudget));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.result.structuredContent.budget.calories).toBe(2000);
    expect(getGoals).toHaveBeenCalledWith("user-2");
  });

  test("refuses GET and DELETE: the endpoint has no stream or session", async () => {
    for (const [handler, method] of [
      [GET, "GET"],
      [DELETE, "DELETE"],
    ] as const) {
      const response = await handler(mcpRequest(undefined, undefined, method));
      expect(response.status).toBe(405);
      expect(response.headers.get("Allow")).toBe("POST, OPTIONS");
    }
  });

  test("rate-limits each Owner on their own", async () => {
    // Freeze the clock: the limiter refills a token every half second, so on
    // a slow runner the loop below would earn one back before it ends.
    vi.useFakeTimers({ toFake: ["Date"] });
    grantAs("busy-owner");
    const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list" };

    for (let index = 0; index < MCP_RATE_LIMIT_PER_MIN; index += 1) {
      expect((await POST(mcpRequest(listTools))).status).toBe(200);
    }

    const refused = await POST(mcpRequest(listTools));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThanOrEqual(
      1,
    );

    grantAs("quiet-owner");
    expect((await POST(mcpRequest(listTools))).status).toBe(200);
  });

  test("doesn't count refused GET and DELETE requests against the Owner", async () => {
    grantAs("polling-owner");

    for (let index = 0; index < MCP_RATE_LIMIT_PER_MIN + 5; index += 1) {
      const handler = index % 2 === 0 ? GET : DELETE;
      expect(
        (await handler(mcpRequest(undefined, "Bearer valid-token", "GET")))
          .status,
      ).toBe(405);
    }

    const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    expect((await POST(mcpRequest(listTools))).status).toBe(200);
  });
});

describe("OPTIONS /api/mcp", () => {
  test("answers the CORS preflight", () => {
    const response = OPTIONS();

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain(
      "Authorization",
    );
  });
});
