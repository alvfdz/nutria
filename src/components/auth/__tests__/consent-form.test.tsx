import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  AI_ASSISTANTS_DOCS,
  ConsentForm,
} from "@/components/auth/consent-form";
import { authClient } from "@/lib/auth/client";

vi.mock("@/lib/auth/client", () => ({
  authClient: { oauth2: { consent: vi.fn() } },
}));

const consent = vi.mocked(authClient.oauth2.consent);

/**
 * Renders the form for a typical request.
 *
 * @param overrides Props to change.
 */
function renderForm(
  overrides: Partial<Parameters<typeof ConsentForm>[0]> = {},
) {
  return render(
    <ConsentForm
      clientName="Claude"
      clientUri="https://claude.ai"
      returnHost="claude.ai"
      abilities={[
        "Read your Budget, Library and plan, add Ingredients and Meals to your Library, and change your plan",
        "Stay connected",
      ]}
      ownerEmail="owner@example.com"
      {...overrides}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ConsentForm", () => {
  test("names the client and lists what it will be able to do", () => {
    renderForm();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Connect Claude to Nutria?",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/https:\/\/claude\.ai/)).toBeInTheDocument();
    expect(
      screen.getByText(/wants to act for owner@example\.com/),
    ).toBeVisible();
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual([
      "Read your Budget, Library and plan, add Ingredients and Meals to your Library, and change your plan",
      "Stay connected",
    ]);
  });

  test("says where the data goes and where the browser returns", () => {
    renderForm();

    expect(
      screen.getByText(/goes to the assistant's provider/),
    ).toBeInTheDocument();
    expect(screen.getByText("claude.ai")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Learn more" })).toHaveAttribute(
      "href",
      AI_ASSISTANTS_DOCS,
    );
  });

  test("falls back to a generic name and leaves out what it doesn't know", () => {
    renderForm({ clientName: "  ", clientUri: null, returnHost: null });

    expect(
      screen.getByRole("heading", {
        name: "Connect An AI assistant to Nutria?",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/sends you back to/)).not.toBeInTheDocument();
  });

  test("posts an Allow and waits for the browser to leave", async () => {
    consent.mockResolvedValue({
      data: { redirect: true, url: "https://claude.ai/cb?code=x" },
      error: null,
    } as never);
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: "Allow" }));

    expect(consent).toHaveBeenCalledWith({ accept: true });
    expect(screen.getByRole("button", { name: "Allowing…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deny" })).toBeDisabled();
  });

  test("posts a Deny", async () => {
    consent.mockResolvedValue({
      data: { redirect: true, url: "https://claude.ai/cb?error=access_denied" },
      error: null,
    } as never);
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: "Deny" }));

    expect(consent).toHaveBeenCalledWith({ accept: false });
    expect(screen.getByRole("button", { name: "Denying…" })).toBeDisabled();
  });

  test("reports a refused answer and lets the Owner try again", async () => {
    consent.mockResolvedValue({
      data: null,
      error: { status: 400, message: "invalid_signature" },
    } as never);
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: "Allow" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Nutria couldn't record your answer.",
    );
    expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
  });

  test("reports a request that got no answer", async () => {
    consent.mockRejectedValue(new TypeError("Failed to fetch"));
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: "Deny" }));

    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
