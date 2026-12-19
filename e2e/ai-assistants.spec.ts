import { createHash, randomBytes } from "node:crypto";

import type { APIRequestContext } from "@playwright/test";

import { storeBudget } from "./database";
import { expect, test } from "./fixtures";

/** Where the assistant waits for the browser to come back. */
const REDIRECT_URI = "http://127.0.0.1:8976/callback";

/** Asks the MCP endpoint for the Budget, as a connected assistant would. */
function getBudget(assistant: APIRequestContext, accessToken: string) {
  return assistant.post("/api/mcp", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json, text/event-stream",
      "Mcp-Protocol-Version": "2025-06-18",
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_budget", arguments: {} },
    },
  });
}

test("an AI assistant reads the Budget once allowed, until it is revoked", async ({
  page,
  playwright,
  baseURL,
}) => {
  await storeBudget();
  // The assistant is another program: it has none of the Owner's cookies.
  const assistant = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  await page.route(`${REDIRECT_URI}?*`, (route) =>
    route.fulfill({ contentType: "text/html", body: "Connected" }),
  );

  const registration = await assistant.post("/api/auth/oauth2/register", {
    data: {
      client_name: "Claude",
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  expect(registration.ok(), await registration.text()).toBe(true);
  const { client_id: clientId } = await registration.json();

  const resource = `${baseURL}/api/mcp`;
  const verifier = randomBytes(32).toString("base64url");
  const authorization = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "nutria offline_access",
    state: "state",
    resource,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  await page.goto(`/api/auth/oauth2/authorize?${authorization}`);
  await expect(
    page.getByRole("heading", { name: "Connect Claude to Nutria?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.waitForURL(`${REDIRECT_URI}?*`);

  const exchange = await assistant.post("/api/auth/oauth2/token", {
    form: {
      grant_type: "authorization_code",
      client_id: clientId,
      code: new URL(page.url()).searchParams.get("code") ?? "",
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
      resource,
    },
  });
  expect(exchange.ok(), await exchange.text()).toBe(true);
  const { access_token: accessToken } = await exchange.json();

  const allowed = await getBudget(assistant, accessToken);
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("2000");

  await page.goto("/account");
  await page.getByRole("button", { name: "Revoke Claude" }).click();
  await page
    .getByRole("alertdialog", { name: "Revoke connected app" })
    .getByRole("button", { name: "Revoke" })
    .click();
  await expect(page.getByText("No connected apps")).toBeVisible();

  expect((await getBudget(assistant, accessToken)).status()).toBe(401);
  await assistant.dispose();
});
