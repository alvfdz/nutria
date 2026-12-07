import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { GET, OPTIONS } from "../route";

const URL = "https://nutria.example.com/.well-known/oauth-protected-resource";

/**
 * Calls the route for the given path segments.
 *
 * @param path The segments after the well-known prefix.
 */
function get(path?: string[]) {
  return GET(new Request(URL), { params: Promise.resolve({ path }) });
}

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_URL", "https://nutria.example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/.well-known/oauth-protected-resource", () => {
  test.each([[undefined], [["api", "mcp"]]])(
    "publishes the MCP endpoint's metadata at %j",
    async (path) => {
      const response = await get(path);

      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await response.json()).toMatchObject({
        resource: "https://nutria.example.com/api/mcp",
        authorization_servers: ["https://nutria.example.com/api/auth"],
      });
    },
  );

  test("answers 404 for any other resource", async () => {
    expect((await get(["api", "other"])).status).toBe(404);
  });

  test("answers the CORS preflight", () => {
    expect(OPTIONS().status).toBe(204);
  });
});
