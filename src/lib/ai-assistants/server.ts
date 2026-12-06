import "server-only";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { getGoals } from "@/lib/goals/repository";
import packageJson from "../../../package.json";
import { toAssistantBudget } from "./budget";
import { getBudgetOutputShape } from "./schema";

/** What AI assistants are told about Nutria when they connect. */
const INSTRUCTIONS =
  "Nutria is the Owner's self-hosted nutrition planner. The Budget is their " +
  "daily calorie target and protein/carbs/fat split, divided into Meal " +
  "Slots that each take a share of the day. Nutria recommends no targets: " +
  "report the Owner's own numbers, and suggest they set a Budget on the " +
  "Goals page when there is none.";

/**
 * Builds the MCP server for one request, acting for one Owner. The endpoint
 * is stateless, so each request gets a fresh server; the Owner's id comes
 * from the request's access token and is closed over by every tool, which
 * scopes its reads and writes by it. No tool takes an Owner from its input.
 *
 * Tools:
 * - `get_budget` (read-only): the Budget and Meal Slots, with each slot's
 *   targets.
 *
 * @param ownerId UUID of the Owner the access token was issued to.
 * @returns A server with every tool registered, not yet connected.
 */
export function createMcpServer(ownerId: string): McpServer {
  const server = new McpServer(
    { name: "nutria", title: "Nutria", version: packageJson.version },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "get_budget",
    {
      title: "Get the Budget",
      description:
        "Returns the Owner's Budget: the daily calorie target, the " +
        "protein/carbs/fat split as percentages and grams, and the Meal " +
        "Slots in dining order with each one's share of the day and its " +
        "calorie and gram targets. `budget` is null until the Owner sets one.",
      outputSchema: getBudgetOutputShape,
      annotations: {
        title: "Get the Budget",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const goals = await getGoals(ownerId);
      const budget = goals ? toAssistantBudget(goals) : null;
      const text = budget
        ? JSON.stringify(budget)
        : "The Owner has not set a Budget yet. They can set one on Nutria's Goals page.";

      return {
        content: [{ type: "text", text }],
        structuredContent: { budget },
      };
    },
  );

  return server;
}
