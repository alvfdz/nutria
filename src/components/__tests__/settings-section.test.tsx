import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { SettingsSection } from "@/components/settings-section";

describe("SettingsSection", () => {
  test("is a region named by its level-2 title, with its note and content", () => {
    render(
      <SettingsSection
        id="s-password"
        title="Password"
        description="Keep it long."
      >
        <button type="button">Change password</button>
      </SettingsSection>,
    );

    const region = screen.getByRole("region", { name: "Password" });
    expect(
      screen.getByRole("heading", { level: 2, name: "Password" }),
    ).toHaveAttribute("id", "s-password");
    expect(region).toHaveTextContent("Keep it long.");
    expect(region).toContainElement(
      screen.getByRole("button", { name: "Change password" }),
    );
  });

  test("lets long content shrink instead of widening the row", () => {
    render(
      <SettingsSection id="s-apps" title="Apps" description="Note.">
        <span>{"x".repeat(300)}</span>
      </SettingsSection>,
    );

    expect(screen.getByText("x".repeat(300)).parentElement).toHaveClass(
      "min-w-0",
    );
  });
});
