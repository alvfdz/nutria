import { describe, expect, test } from "vitest";

import {
  toConnectedAppView,
  UNNAMED_CONNECTED_APP,
} from "@/lib/ai-assistants/display";

describe("toConnectedAppView", () => {
  test("spells out the dates the account page shows", () => {
    expect(
      toConnectedAppView({
        clientId: "client-1",
        name: "Claude",
        connectedAt: new Date(2026, 11, 1, 9, 30),
        lastUsedAt: new Date(2026, 11, 7, 23, 59),
      }),
    ).toEqual({
      clientId: "client-1",
      name: "Claude",
      connectedOn: "1 Dec 2026",
      lastUsedOn: "7 Dec 2026",
    });
  });

  test("keeps a never-used app's last use empty", () => {
    expect(
      toConnectedAppView({
        clientId: "client-1",
        name: "Claude",
        connectedAt: new Date(2026, 11, 1),
        lastUsedAt: null,
      }).lastUsedOn,
    ).toBeNull();
  });

  test("names an app that registered without a name, or with a blank one", () => {
    for (const name of [null, "", "   "]) {
      expect(
        toConnectedAppView({
          clientId: "client-1",
          name,
          connectedAt: new Date(2026, 11, 1),
          lastUsedAt: null,
        }).name,
      ).toBe(UNNAMED_CONNECTED_APP);
    }
  });

  test("trims the registered name", () => {
    expect(
      toConnectedAppView({
        clientId: "client-1",
        name: "  Claude  ",
        connectedAt: new Date(2026, 11, 1),
        lastUsedAt: null,
      }).name,
    ).toBe("Claude");
  });
});
