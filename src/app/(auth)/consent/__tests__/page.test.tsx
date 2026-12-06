import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { render, screen } from "@testing-library/react";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, test, vi } from "vitest";

import ConsentPage from "@/app/(auth)/consent/page";
import { getConsentClient } from "@/lib/ai-assistants/repository";
import { SCOPE_ABILITIES } from "@/lib/ai-assistants/scopes";
import { getCurrentUser } from "@/lib/auth/session";
import { testUser } from "@test/factories";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@better-auth/oauth-provider", () => ({
  verifyOAuthQueryParams: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/auth/auth", () => ({
  getAuth: () => ({ $context: Promise.resolve({ secret: "the-secret" }) }),
}));
vi.mock("@/lib/ai-assistants/repository", () => ({
  getConsentClient: vi.fn(),
}));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));

/** A signed authorization request, as the provider sends it here. */
const signedQuery = {
  response_type: "code",
  client_id: "client-1",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  scope: "nutria offline_access",
  ba_param: ["client_id", "redirect_uri"],
  exp: "1765000000",
  sig: "signature",
};

/** Resolves the page for the given query, the way Next.js would. */
function page(searchParams: Record<string, string | string[]> = signedQuery) {
  return ConsentPage({
    params: Promise.resolve({}),
    searchParams: Promise.resolve(searchParams),
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue(testUser);
  vi.mocked(verifyOAuthQueryParams).mockResolvedValue(true);
  vi.mocked(getConsentClient).mockResolvedValue({
    clientId: "client-1",
    name: "Claude",
    uri: "https://claude.ai",
  });
});

describe("ConsentPage", () => {
  test("names the client, its abilities and where it returns", async () => {
    render(await page());

    expect(
      screen.getByRole("heading", { name: "Connect Claude to Nutria?" }),
    ).toBeInTheDocument();
    expect(screen.getByText(SCOPE_ABILITIES.nutria)).toBeInTheDocument();
    expect(screen.getByText(SCOPE_ABILITIES.offline_access)).toBeVisible();
    expect(screen.getByText("claude.ai")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
    expect(getConsentClient).toHaveBeenCalledWith("client-1");
  });

  test("checks the request's signature with the auth secret", async () => {
    await page();

    const [query, secret] = vi.mocked(verifyOAuthQueryParams).mock.calls[0];
    expect(secret).toBe("the-secret");
    const params = new URLSearchParams(query);
    expect(params.get("sig")).toBe("signature");
    expect(params.getAll("ba_param")).toEqual(["client_id", "redirect_uri"]);
  });

  test("sends a signed-out visitor to sign in, then back here", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);

    await expect(page()).rejects.toThrow("NEXT_REDIRECT");

    const target = vi.mocked(redirect).mock.calls[0][0];
    const next = new URL(target, "http://localhost").searchParams.get("next");
    expect(next).toMatch(/^\/consent\?/);
    expect(new URLSearchParams(next!.split("?")[1]).get("sig")).toBe(
      "signature",
    );
    expect(verifyOAuthQueryParams).not.toHaveBeenCalled();
  });

  test("turns away a request with a bad or expired signature", async () => {
    vi.mocked(verifyOAuthQueryParams).mockResolvedValue(false);

    render(await page());

    expect(
      screen.getByRole("heading", { name: "This request has expired" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(getConsentClient).not.toHaveBeenCalled();
  });

  test("turns away a request with no client", async () => {
    const withoutClient: Record<string, string | string[]> = { ...signedQuery };
    delete withoutClient.client_id;

    render(await page(withoutClient));

    expect(screen.getByText(/Start connecting again/)).toBeInTheDocument();
    expect(verifyOAuthQueryParams).not.toHaveBeenCalled();
  });

  test("turns away a request for a client that no longer exists", async () => {
    vi.mocked(getConsentClient).mockResolvedValue(null);

    render(await page());

    expect(
      screen.getByRole("heading", { name: "This request has expired" }),
    ).toBeInTheDocument();
  });

  test("leaves the return host out for a native app's custom scheme", async () => {
    render(
      await page({ ...signedQuery, redirect_uri: "cursor://anysphere/cb" }),
    );

    expect(screen.queryByText(/sends you back to/)).not.toBeInTheDocument();
  });

  test("leaves the return host out when the redirect URI is not a URL", async () => {
    render(await page({ ...signedQuery, redirect_uri: "not a url" }));

    expect(screen.queryByText(/sends you back to/)).not.toBeInTheDocument();
  });

  test("uses the first client_id, and tolerates missing or empty values", async () => {
    const query: Record<string, string | string[] | undefined> = {
      ...signedQuery,
      client_id: ["client-1", "client-2"],
      redirect_uri: undefined,
    };

    render(await page(query as Record<string, string | string[]>));

    expect(getConsentClient).toHaveBeenCalledWith("client-1");
    expect(screen.queryByText(/sends you back to/)).not.toBeInTheDocument();
    const [verified] = vi.mocked(verifyOAuthQueryParams).mock.calls[0];
    expect(new URLSearchParams(verified).has("redirect_uri")).toBe(false);
  });

  test("lists every ability when the request names no scope", async () => {
    const withoutScope: Record<string, string | string[]> = { ...signedQuery };
    delete withoutScope.scope;

    render(await page(withoutScope));

    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
