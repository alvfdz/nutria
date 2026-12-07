import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  isWellKnownPath,
  protectedResourceMetadata,
} from "@/lib/ai-assistants/metadata";

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_URL", "https://nutria.example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("protectedResourceMetadata", () => {
  test("names the MCP endpoint, Nutria as its issuer, and the scopes", () => {
    expect(protectedResourceMetadata()).toEqual({
      resource: "https://nutria.example.com/api/mcp",
      authorization_servers: ["https://nutria.example.com/api/auth"],
      scopes_supported: ["nutria", "offline_access"],
      bearer_methods_supported: ["header"],
      resource_name: "Nutria",
    });
  });
});

describe("isWellKnownPath", () => {
  test("accepts the bare well-known path and the document's own path", () => {
    expect(isWellKnownPath(undefined, "/api/mcp")).toBe(true);
    expect(isWellKnownPath([], "/api/mcp")).toBe(true);
    expect(isWellKnownPath(["api", "mcp"], "/api/mcp")).toBe(true);
  });

  test("refuses any other path", () => {
    expect(isWellKnownPath(["api"], "/api/mcp")).toBe(false);
    expect(isWellKnownPath(["api", "mcp", "x"], "/api/mcp")).toBe(false);
    expect(isWellKnownPath(["api", "auth"], "/api/mcp")).toBe(false);
  });
});
