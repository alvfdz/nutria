import { describe, expect, test } from "vitest";

import {
  abilitiesFor,
  SCOPE_ABILITIES,
  SUPPORTED_SCOPES,
} from "@/lib/ai-assistants/scopes";

describe("abilitiesFor", () => {
  test("lists what each requested scope allows, in a fixed order", () => {
    expect(abilitiesFor("offline_access nutria")).toEqual([
      SCOPE_ABILITIES.nutria,
      SCOPE_ABILITIES.offline_access,
    ]);
  });

  test("lists only the scopes requested", () => {
    expect(abilitiesFor("nutria")).toEqual([SCOPE_ABILITIES.nutria]);
  });

  test("leaves out scopes Nutria doesn't know", () => {
    expect(abilitiesFor("nutria admin")).toEqual([SCOPE_ABILITIES.nutria]);
  });

  test("lists every scope when the request names none", () => {
    const all = SUPPORTED_SCOPES.map((scope) => SCOPE_ABILITIES[scope]);

    expect(abilitiesFor(undefined)).toEqual(all);
    expect(abilitiesFor("  ")).toEqual(all);
  });
});
