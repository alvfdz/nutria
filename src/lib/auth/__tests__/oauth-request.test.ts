import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { isSignedOAuthRequest, toQuery } from "@/lib/auth/oauth-request";

vi.mock("@better-auth/oauth-provider", () => ({
  verifyOAuthQueryParams: vi.fn(),
}));
vi.mock("@/lib/auth/auth", () => ({
  getAuth: () => ({ $context: Promise.resolve({ secret: "the-secret" }) }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("toQuery", () => {
  test("keeps repeated parameters and drops missing ones", () => {
    expect(
      toQuery({ client_id: "c", ba_param: ["a", "b"], next: undefined }),
    ).toBe("client_id=c&ba_param=a&ba_param=b");
  });
});

describe("isSignedOAuthRequest", () => {
  test("checks a query that carries a signature against the auth secret", async () => {
    vi.mocked(verifyOAuthQueryParams).mockResolvedValue(true);

    await expect(
      isSignedOAuthRequest({ client_id: "c", sig: "s", exp: "1" }),
    ).resolves.toBe(true);
    expect(verifyOAuthQueryParams).toHaveBeenCalledWith(
      "client_id=c&sig=s&exp=1",
      "the-secret",
    );
  });

  test("refuses a forged or expired signature", async () => {
    vi.mocked(verifyOAuthQueryParams).mockResolvedValue(false);

    await expect(isSignedOAuthRequest({ sig: "forged" })).resolves.toBe(false);
  });

  test("doesn't bother verifying a query with no signature", async () => {
    await expect(isSignedOAuthRequest({ next: "/meals" })).resolves.toBe(false);
    expect(verifyOAuthQueryParams).not.toHaveBeenCalled();
  });
});
