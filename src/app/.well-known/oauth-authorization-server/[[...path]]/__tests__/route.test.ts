import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { getAuth } from "@/lib/auth/auth";
import { GET, OPTIONS } from "../route";

const metadataHandler = vi.fn();

vi.mock("@better-auth/oauth-provider", () => ({
  oauthProviderAuthServerMetadata: vi.fn(() => metadataHandler),
}));
vi.mock("@/lib/auth/auth", () => ({ getAuth: vi.fn(() => "auth") }));

const URL = "https://nutria.example.com/.well-known/oauth-authorization-server";

/**
 * Calls the route for the given path segments.
 *
 * @param path The segments after the well-known prefix.
 */
function get(path?: string[]) {
  return GET(new Request(URL), { params: Promise.resolve({ path }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  metadataHandler.mockResolvedValue(
    Response.json({ issuer: "https://nutria.example.com/api/auth" }),
  );
});

describe("/.well-known/oauth-authorization-server", () => {
  test.each([[undefined], [["api", "auth"]]])(
    "serves Better Auth's metadata at %j",
    async (path) => {
      const response = await get(path);

      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await response.json()).toEqual({
        issuer: "https://nutria.example.com/api/auth",
      });
      expect(oauthProviderAuthServerMetadata).toHaveBeenCalledWith("auth");
      expect(getAuth).toHaveBeenCalled();
    },
  );

  test("answers 404 for any other issuer", async () => {
    expect((await get(["api", "mcp"])).status).toBe(404);
    expect(metadataHandler).not.toHaveBeenCalled();
  });

  test("answers the CORS preflight", () => {
    expect(OPTIONS().status).toBe(204);
  });
});
