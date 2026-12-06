import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { toAssistantBudget } from "@/lib/ai-assistants/budget";
import { createMcpServer } from "@/lib/ai-assistants/server";
import { getGoals } from "@/lib/goals/repository";
import { makeGoals, makeUser, testUser } from "@test/factories";

vi.mock("@/lib/goals/repository", () => ({ getGoals: vi.fn() }));

let client: Client;

/**
 * Connects an in-memory MCP client to a server acting for `ownerId`.
 *
 * @param ownerId The Owner the server acts for.
 */
async function connect(ownerId: string) {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await createMcpServer(ownerId).connect(serverTransport);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientTransport);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  await client?.close();
});

describe("createMcpServer", () => {
  test("introduces itself as Nutria, with instructions", async () => {
    await connect(testUser.id);

    expect(client.getServerVersion()?.name).toBe("nutria");
    expect(client.getInstructions()).toContain("Budget");
  });

  test("offers get_budget as a read-only tool that needs no input", async () => {
    await connect(testUser.id);

    const { tools } = await client.listTools();
    const tool = tools.find((candidate) => candidate.name === "get_budget");

    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(tool?.inputSchema.properties ?? {}).toEqual({});
    expect(tool?.outputSchema?.properties).toHaveProperty("budget");
  });
});

describe("get_budget", () => {
  test("returns the Owner's Budget and Meal Slots", async () => {
    const goals = makeGoals();
    vi.mocked(getGoals).mockResolvedValue(goals);
    await connect(testUser.id);

    const result = await client.callTool({ name: "get_budget" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      budget: toAssistantBudget(goals),
    });
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify(toAssistantBudget(goals)) },
    ]);
  });

  test("reads only the Owner the server acts for", async () => {
    vi.mocked(getGoals).mockResolvedValue(makeGoals());
    const other = makeUser({ id: "user-2" });
    await connect(other.id);

    await client.callTool({ name: "get_budget" });

    expect(getGoals).toHaveBeenCalledTimes(1);
    expect(getGoals).toHaveBeenCalledWith("user-2");
  });

  test("ignores an Owner passed as an argument", async () => {
    vi.mocked(getGoals).mockResolvedValue(null);
    await connect(testUser.id);

    await client.callTool({
      name: "get_budget",
      arguments: { ownerId: "user-2" },
    });

    expect(getGoals).toHaveBeenCalledWith(testUser.id);
  });

  test("tells an Owner with no Budget yet where to set one", async () => {
    vi.mocked(getGoals).mockResolvedValue(null);
    await connect(testUser.id);

    const result = await client.callTool({ name: "get_budget" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ budget: null });
    expect(result.content).toEqual([
      {
        type: "text",
        text: expect.stringContaining("Goals page"),
      },
    ]);
  });
});
