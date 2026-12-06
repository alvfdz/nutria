import { afterEach, describe, expect, test, vi } from "vitest";

import {
  issuerUrl,
  mcpUrl,
  protectedResourceMetadataUrl,
  publicOrigin,
} from "@/lib/ai-assistants/endpoints";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("endpoints", () => {
  test("build every URL from BETTER_AUTH_URL's origin", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://nutria.example.com/some/path/");

    expect(publicOrigin()).toBe("https://nutria.example.com");
    expect(mcpUrl()).toBe("https://nutria.example.com/api/mcp");
    expect(issuerUrl()).toBe("https://nutria.example.com/api/auth");
    expect(protectedResourceMetadataUrl()).toBe(
      "https://nutria.example.com/.well-known/oauth-protected-resource/api/mcp",
    );
  });

  test("keep a non-default port, as the desktop app's loopback address has", () => {
    vi.stubEnv("BETTER_AUTH_URL", "http://127.0.0.1:47321");

    expect(mcpUrl()).toBe("http://127.0.0.1:47321/api/mcp");
  });

  test("throw when BETTER_AUTH_URL is unset", () => {
    vi.stubEnv("BETTER_AUTH_URL", "");

    expect(() => publicOrigin()).toThrow("BETTER_AUTH_URL is not set.");
  });
});
