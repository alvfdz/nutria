import { beforeEach, describe, expect, test, vi } from "vitest";

import { getAuth } from "@/lib/auth/auth";
import { GET, OPTIONS, POST } from "../route";

const handler = vi.fn();

vi.mock("@/lib/auth/auth", () => ({ getAuth: vi.fn() }));

/**
 * Builds a request to an auth endpoint.
 *
 * @param path The path under the origin.
 * @param method The HTTP method.
 */
function authRequest(path: string, method = "POST") {
  return new Request(`https://nutria.example.com${path}`, { method });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuth).mockReturnValue({ handler } as never);
  handler.mockImplementation(async () => Response.json({ ok: true }));
});

describe("/api/auth/*", () => {
  test("hands every request to Better Auth", async () => {
    const request = authRequest("/api/auth/sign-in/email");

    const response = await POST(request);

    expect(handler).toHaveBeenCalledWith(request);
    expect(await response.json()).toEqual({ ok: true });
  });

  test.each([
    "/api/auth/oauth2/register",
    "/api/auth/oauth2/token",
    "/api/auth/oauth2/revoke",
  ])("opens %s to other origins", async (path) => {
    const response = await POST(authRequest(path));

    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(OPTIONS(authRequest(path, "OPTIONS")).status).toBe(204);
  });

  test("keeps Nutria's own auth endpoints same-origin", async () => {
    const response = await GET(authRequest("/api/auth/get-session", "GET"));

    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(
      OPTIONS(authRequest("/api/auth/oauth2/consent", "OPTIONS")).status,
    ).toBe(404);
  });
});
