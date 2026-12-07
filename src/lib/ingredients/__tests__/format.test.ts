import { describe, expect, test } from "vitest";

import { formatMacro, roundMacro } from "@/lib/ingredients/format";

describe("formatMacro", () => {
  test("renders whole numbers without a decimal part", () => {
    expect(formatMacro(165)).toBe("165");
    expect(formatMacro(0)).toBe("0");
    expect(formatMacro(100)).toBe("100");
  });

  test("keeps a single decimal for fractional values", () => {
    expect(formatMacro(31.5)).toBe("31.5");
    expect(formatMacro(0.4)).toBe("0.4");
    expect(formatMacro(99.9)).toBe("99.9");
  });

  test("rounds to one decimal place", () => {
    expect(formatMacro(12.34)).toBe("12.3");
    expect(formatMacro(12.66)).toBe("12.7");
  });

  test("drops a decimal that rounds away", () => {
    expect(formatMacro(12.04)).toBe("12");
    expect(formatMacro(29.999999999999996)).toBe("30");
  });
});

describe("roundMacro", () => {
  test("rounds to one decimal place", () => {
    expect(roundMacro(12.34)).toBe(12.3);
    expect(roundMacro(12.66)).toBe(12.7);
  });

  test("lands sums that are a hair off on the number a person would write", () => {
    expect(roundMacro(0.1 + 0.2)).toBe(0.3);
    expect(roundMacro(99.99999)).toBe(100);
  });

  test("keeps whole numbers and zero as they are", () => {
    expect(roundMacro(165)).toBe(165);
    expect(roundMacro(0)).toBe(0);
  });
});
