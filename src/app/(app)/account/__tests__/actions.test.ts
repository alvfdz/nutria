import { refresh } from "next/cache";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  downloadBackupAction,
  revokeConnectedAppAction,
} from "@/app/(app)/account/actions";
import { ConnectedAppNotFoundError } from "@/lib/ai-assistants/errors";
import { initialConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";
import { revokeConnectedApp } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";
import { readBackupSource } from "@/lib/backup/repository";
import { testUser } from "@test/factories";
import packageJson from "../../../../../package.json";

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/ai-assistants/repository", () => ({
  revokeConnectedApp: vi.fn(),
}));
vi.mock("@/lib/backup/repository", () => ({ readBackupSource: vi.fn() }));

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

describe("downloadBackupAction", () => {
  const empty = { ingredients: [], meals: [], budget: null, plannedMeals: [] };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 30));
    vi.mocked(readBackupSource).mockResolvedValue(empty);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("returns a file name stamped with the current time and the Owner's Backup as JSON", async () => {
    vi.mocked(readBackupSource).mockResolvedValue({
      ...empty,
      ingredients: [
        {
          id: "9f1c1f9e-0000-4000-8000-000000000001",
          name: "Oats",
          caloriesPer100g: 389,
          proteinPer100g: 16.9,
          carbsPer100g: 66.3,
          fatPer100g: 6.9,
        },
      ],
    });

    const state = await downloadBackupAction();

    expect(readBackupSource).toHaveBeenCalledWith(testUser.id);
    expect(state.status).toBe("success");
    if (state.status !== "success") return;
    expect(state.fileName).toBe("nutria-backup-2026-12-12-093000.json");
    expect(JSON.parse(state.contents)).toEqual({
      format: "nutria-backup",
      version: 1,
      createdAt: new Date(2026, 11, 12, 9, 30).toISOString(),
      appVersion: packageJson.version,
      ingredients: [
        {
          id: "ingredient-1",
          name: "Oats",
          caloriesPer100g: 389,
          proteinPer100g: 16.9,
          carbsPer100g: 66.3,
          fatPer100g: 6.9,
        },
      ],
      meals: [],
      budget: null,
      plannedMeals: [],
    });
  });

  test("holds no account details, even when the Library is empty", async () => {
    const state = await downloadBackupAction();

    expect(state.status).toBe("success");
    if (state.status !== "success") return;
    for (const secret of [testUser.id, testUser.email, testUser.name]) {
      expect(state.contents).not.toContain(secret);
    }
  });

  test("lets the login redirect through and reads nothing when signed out", async () => {
    const redirectToLogin = new Error("NEXT_REDIRECT");
    vi.mocked(requireUser).mockRejectedValue(redirectToLogin);

    await expect(downloadBackupAction()).rejects.toBe(redirectToLogin);
    expect(readBackupSource).not.toHaveBeenCalled();
  });

  test("returns a form error when the data can't be read", async () => {
    vi.mocked(readBackupSource).mockRejectedValue(new Error("down"));

    await expect(downloadBackupAction()).resolves.toEqual({
      status: "error",
      formError: "The backup could not be made. Please try again.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});
