import { refresh } from "next/cache";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  downloadBackupAction,
  restoreBackupAction,
  revokeConnectedAppAction,
} from "@/app/(app)/account/actions";
import { ConnectedAppNotFoundError } from "@/lib/ai-assistants/errors";
import { initialConnectedAppRevokeState } from "@/lib/ai-assistants/form-state";
import { revokeConnectedApp } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";
import { initialBackupRestoreState } from "@/lib/backup/form-state";
import { readBackupSource, replaceWithBackup } from "@/lib/backup/repository";
import { BACKUP_MAX_BYTES } from "@/lib/backup/types";
import { testUser } from "@test/factories";
import packageJson from "../../../../../package.json";

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/ai-assistants/repository", () => ({
  revokeConnectedApp: vi.fn(),
}));
vi.mock("@/lib/backup/repository", () => ({
  readBackupSource: vi.fn(),
  replaceWithBackup: vi.fn(),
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

describe("restoreBackupAction", () => {
  const contents = {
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
  };
  const header = { format: "nutria-backup", version: 1 };

  /**
   * Submits a Restore.
   *
   * @param file What the `file` field holds; nothing when left out.
   */
  function restore(file?: File | string) {
    const formData = new FormData();
    if (file !== undefined) formData.set("file", file);
    return restoreBackupAction(initialBackupRestoreState, formData);
  }

  /** A picked file holding the given value as JSON. */
  const jsonFile = (value: unknown) =>
    new File([JSON.stringify(value)], "backup.json");

  beforeEach(() => {
    vi.mocked(replaceWithBackup).mockResolvedValue();
  });

  test("replaces the Owner's data with the file's and refreshes", async () => {
    const state = await restore(jsonFile({ ...header, ...contents }));

    expect(state).toEqual({ status: "success" });
    expect(replaceWithBackup).toHaveBeenCalledExactlyOnceWith(
      testUser.id,
      contents,
    );
    expect(refresh).toHaveBeenCalledOnce();
  });

  test("lets the login redirect through and replaces nothing when signed out", async () => {
    const redirectToLogin = new Error("NEXT_REDIRECT");
    vi.mocked(requireUser).mockRejectedValue(redirectToLogin);

    await expect(restore(jsonFile({ ...header, ...contents }))).rejects.toBe(
      redirectToLogin,
    );
    expect(replaceWithBackup).not.toHaveBeenCalled();
  });

  test.each([
    ["no file", undefined, "Choose a backup file to restore."],
    ["text instead of a file", "{}", "Choose a backup file to restore."],
    [
      "a file that isn't a Backup",
      new File(["Oats, 80 g"], "notes.txt"),
      "This file isn't a Nutria backup. Choose one you downloaded from the Account page.",
    ],
    [
      "a Backup from a newer Nutria",
      jsonFile({ ...header, version: 2 }),
      "This backup was made by a newer version of Nutria. Update Nutria, then restore it.",
    ],
    [
      "a Backup with an invalid value",
      jsonFile({
        ...header,
        ...contents,
        ingredients: [{ ...contents.ingredients[0], fatPer100g: -1 }],
      }),
      "Nothing was restored because this backup is invalid. Ingredient “Oats”: fat cannot be negative.",
    ],
    [
      "a Backup with a broken link",
      jsonFile({
        ...header,
        ...contents,
        meals: [
          {
            id: "meal-1",
            name: "Shake",
            items: [{ ingredientId: "gone", grams: 80 }],
          },
        ],
      }),
      "Nothing was restored because this backup is invalid. Meal “Shake”, item 1: its ingredient is not in this backup.",
    ],
    [
      "a Backup that reuses an id",
      jsonFile({
        ...header,
        ...contents,
        ingredients: [
          contents.ingredients[0],
          { ...contents.ingredients[0], name: "Milk" },
        ],
      }),
      "Nothing was restored because this backup is invalid. Ingredient “Milk”: another ingredient has the same id.",
    ],
  ])("refuses %s and changes nothing", async (_what, file, formError) => {
    await expect(restore(file)).resolves.toEqual({
      status: "error",
      formError,
    });
    expect(replaceWithBackup).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  test("refuses a file over the size cap without reading it", async () => {
    const file = new File(["x".repeat(BACKUP_MAX_BYTES + 1)], "backup.json");
    const text = vi.spyOn(File.prototype, "text");

    await expect(restore(file)).resolves.toEqual({
      status: "error",
      formError: "This file is too large. A backup can be up to 5\u2009MB.",
    });
    expect(text).not.toHaveBeenCalled();
    expect(replaceWithBackup).not.toHaveBeenCalled();
  });

  test("reads a file of exactly the size cap", async () => {
    const json = JSON.stringify({ ...header, ...contents });
    const file = new File([json.padEnd(BACKUP_MAX_BYTES)], "backup.json");

    await expect(restore(file)).resolves.toEqual({ status: "success" });
  });

  test("returns a form error when the data can't be replaced", async () => {
    vi.mocked(replaceWithBackup).mockRejectedValue(new Error("down"));

    await expect(
      restore(jsonFile({ ...header, ...contents })),
    ).resolves.toEqual({
      status: "error",
      formError: "The backup could not be restored. Please try again.",
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});
