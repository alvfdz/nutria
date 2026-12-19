import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { restoreBackupAction } from "@/app/(app)/account/actions";
import AccountPage from "@/app/(app)/account/page";
import { listConnectedApps } from "@/lib/ai-assistants/repository";
import { requireUser } from "@/lib/auth/session";
import { testUser } from "@test/factories";

vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));
vi.mock("@/lib/ai-assistants/repository", () => ({
  listConnectedApps: vi.fn(),
}));
vi.mock("@/app/(app)/account/actions", () => ({
  revokeConnectedAppAction: vi.fn(),
  downloadBackupAction: vi.fn(),
  restoreBackupAction: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listConnectedApps).mockResolvedValue([]);
});

/**
 * The settings section a level-2 heading names.
 *
 * @param name The heading's text.
 */
function section(name: string) {
  return screen.getByRole("region", { name });
}

describe("AccountPage", () => {
  test("names the account and offers the password form", async () => {
    vi.mocked(requireUser).mockResolvedValue({
      id: "user-1",
      name: "Owner",
      email: "owner@example.com",
    });

    render(await AccountPage());

    expect(
      screen.getByRole("heading", { level: 1, name: "Account" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Owner")).toBeInTheDocument();
    expect(screen.getByText("owner@example.com")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Change password" }),
    ).toBeInTheDocument();
  });

  test("links to the tutorial replay", async () => {
    vi.mocked(requireUser).mockResolvedValue({
      id: "user-1",
      name: "Owner",
      email: "owner@example.com",
    });

    render(await AccountPage());

    expect(
      screen.getByRole("link", { name: "Replay the tutorial" }),
    ).toHaveAttribute("href", "/?tutorial=replay");
    expect(
      screen.getByRole("link", { name: "Replay the tutorial" }),
    ).not.toHaveClass("border-transparent");
  });

  test("lays the settings out in order: Connected apps, password, Backup, tutorial", async () => {
    vi.mocked(requireUser).mockResolvedValue(testUser);

    render(await AccountPage());

    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(["Connected apps", "Change password", "Backup", "Tutorial"]);
    expect(
      within(section("Tutorial")).getByRole("link", {
        name: "Replay the tutorial",
      }),
    ).toBeInTheDocument();
  });

  test("names who is signed in, in the header", async () => {
    vi.mocked(requireUser).mockResolvedValue({
      id: "user-1",
      name: "Owner",
      email: "owner@example.com",
    });

    render(await AccountPage());

    const header = screen.getByRole("banner");
    expect(header).toHaveTextContent("Signed in as Owner");
    expect(header).toHaveTextContent("owner@example.com");
  });

  test("opts into the design-system palette", async () => {
    vi.mocked(requireUser).mockResolvedValue({
      id: "user-1",
      name: "Owner",
      email: "owner@example.com",
    });

    render(await AccountPage());

    expect(screen.getByRole("main")).toHaveClass(
      "nutria-theme",
      "tabular-nums",
    );
  });

  test("truncates a long name and email, keeping the full text in `title`", async () => {
    const name = "N".repeat(80);
    const email = `${"e".repeat(120)}@example.com`;
    vi.mocked(requireUser).mockResolvedValue({ id: "user-1", name, email });

    render(await AccountPage());

    for (const value of [name, email]) {
      const element = screen.getByText(value);
      expect(element).toHaveClass("min-w-0", "truncate");
      expect(element).toHaveAttribute("title", value);
    }
  });

  test("sends a signed-out visitor to the login screen", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(AccountPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(listConnectedApps).not.toHaveBeenCalled();
  });

  test("says a password change also revokes the connected apps", async () => {
    vi.mocked(requireUser).mockResolvedValue(testUser);

    render(await AccountPage());

    expect(section("Change password")).toHaveTextContent(
      "This signs out your other devices and revokes your connected apps.",
    );
  });

  test("with no Connected apps, says so and points to the guide", async () => {
    vi.mocked(requireUser).mockResolvedValue(testUser);

    render(await AccountPage());

    const apps = section("Connected apps");
    expect(listConnectedApps).toHaveBeenCalledWith(testUser.id);
    expect(within(apps).getByText("No connected apps")).toBeInTheDocument();
    expect(
      within(apps).getByRole("link", { name: "Connect an AI assistant" }),
    ).toHaveAttribute(
      "href",
      "https://alvfdz.github.io/nutria/guide/ai-assistants/",
    );
  });

  test("lists the Owner's Connected apps with their dates and a Revoke button", async () => {
    vi.mocked(requireUser).mockResolvedValue(testUser);
    vi.mocked(listConnectedApps).mockResolvedValue([
      {
        clientId: "client-1",
        name: "Claude",
        connectedAt: new Date(2026, 11, 1, 10),
        lastUsedAt: new Date(2026, 11, 7, 8),
      },
      {
        clientId: "client-2",
        name: null,
        connectedAt: new Date(2026, 11, 3, 10),
        lastUsedAt: null,
      },
    ]);

    render(await AccountPage());

    const rows = within(section("Connected apps")).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(
      "ClaudeConnected 1 Dec 2026 · Last used 7 Dec 2026",
    );
    expect(rows[1]).toHaveTextContent(
      "Unnamed AI assistantConnected 3 Dec 2026 · Not used yet",
    );
    expect(
      within(rows[0]).getByRole("button", { name: "Revoke Claude" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("No connected apps")).not.toBeInTheDocument();
  });

  test("offers a Backup download, saying what it holds", async () => {
    vi.mocked(requireUser).mockResolvedValue(testUser);

    render(await AccountPage());

    const backup = section("Backup");
    expect(backup).toHaveTextContent(
      "A copy of your library, budget and planned meals to keep somewhere safe.",
    );
    expect(
      within(backup).getByRole("button", { name: "Download a backup" }),
    ).toBeEnabled();
  });

  test("offers to restore a Backup, and confirms before submitting anything", async () => {
    vi.mocked(requireUser).mockResolvedValue(testUser);

    render(await AccountPage());

    const backup = within(section("Backup"));
    expect(
      backup.getByRole("button", { name: "Restore from a backup" }),
    ).toBeEnabled();

    await userEvent.upload(
      backup.getByLabelText("Backup file to restore"),
      new File(["{}"], "backup.json"),
    );

    expect(
      screen.getByRole("alertdialog", { name: "Restore from a backup" }),
    ).toBeInTheDocument();
    expect(restoreBackupAction).not.toHaveBeenCalled();
  });
});
