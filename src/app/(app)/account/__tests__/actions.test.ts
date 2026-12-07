import { refresh } from "next/cache";

import { beforeEach, describe, expect, test, vi } from "vitest";

import { revokeConnectedAppAction } from "@/app/(app)/account/actions";
import { ConnectedAppNotFoundError } from "@/lib/ai-assistants/errors";
import { initialConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";
import { revokeConnectedApp } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";
import { testUser } from "@test/factories";

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/ai-assistants/repository", () => ({
  revokeConnectedApp: vi.fn(),
}));

/**
 * Builds the Revoke confirmation's submission.
 *
 * @param fields The hidden fields to send.
 */
function revokeForm(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.set(name, value);
  }
  return formData;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireUser).mockResolvedValue(testUser);
});

describe("revokeConnectedAppAction", () => {
  test("revokes the Owner's Connected app and echoes its name back", async () => {
    const state = await revokeConnectedAppAction(
      initialConnectedAppRevokeState,
      revokeForm({ clientId: "client-1", name: "Claude" }),
    );

    expect(revokeConnectedApp).toHaveBeenCalledWith(testUser.id, "client-1");
    expect(refresh).toHaveBeenCalledOnce();
    expect(state).toEqual({ status: "success", revokedName: "Claude" });
  });

  test("echoes an empty name when the hidden field is not a string", async () => {
    const formData = revokeForm({ clientId: "client-1" });
    formData.set("name", new File(["Claude"], "name.txt"));

    const state = await revokeConnectedAppAction(
      initialConnectedAppRevokeState,
      formData,
    );

    expect(state).toEqual({ status: "success", revokedName: "" });
  });

  test("lets the login redirect through and revokes nothing when signed out", async () => {
    const redirectToLogin = new Error("NEXT_REDIRECT");
    vi.mocked(requireUser).mockRejectedValue(redirectToLogin);

    await expect(
      revokeConnectedAppAction(
        initialConnectedAppRevokeState,
        revokeForm({ clientId: "client-1" }),
      ),
    ).rejects.toBe(redirectToLogin);
    expect(revokeConnectedApp).not.toHaveBeenCalled();
  });

  test("refuses to run without a client id", async () => {
    const state = await revokeConnectedAppAction(
      initialConnectedAppRevokeState,
      revokeForm({ name: "Claude" }),
    );

    expect(state).toEqual({
      status: "error",
      formError: "The app could not be revoked. Please try again.",
    });
    expect(revokeConnectedApp).not.toHaveBeenCalled();
  });

  test("says so, and refreshes the list, when the app is no longer connected", async () => {
    vi.mocked(revokeConnectedApp).mockRejectedValue(
      new ConnectedAppNotFoundError("client-1"),
    );

    const state = await revokeConnectedAppAction(
      initialConnectedAppRevokeState,
      revokeForm({ clientId: "client-1", name: "Claude" }),
    );

    expect(state).toEqual({
      status: "error",
      formError: "This app is no longer connected.",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  test("returns a form error when the revocation fails", async () => {
    vi.mocked(revokeConnectedApp).mockRejectedValue(new Error("down"));

    const state = await revokeConnectedAppAction(
      initialConnectedAppRevokeState,
      revokeForm({ clientId: "client-1", name: "Claude" }),
    );

    expect(state).toEqual({
      status: "error",
      formError: "The app could not be revoked. Please try again.",
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});
