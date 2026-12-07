import { describe, expect, test } from "vitest";

import {
  PlanDayPassedError,
  PlannedMealEatenError,
  PlannedMealNotTodayError,
} from "@/lib/plan/errors";
import {
  assertDayOpen,
  assertSwappable,
  assertTickable,
} from "@/lib/plan/rules";

const TODAY = "2026-10-13";
const YESTERDAY = "2026-10-12";
const TOMORROW = "2026-10-14";

describe("assertDayOpen", () => {
  test.each([TODAY, TOMORROW])("accepts %s", (date) => {
    expect(() => assertDayOpen(date, TODAY)).not.toThrow();
  });

  test("refuses a day that has passed", () => {
    expect(() => assertDayOpen(YESTERDAY, TODAY)).toThrow(
      new PlanDayPassedError(YESTERDAY),
    );
  });

  test("compares across month and year boundaries", () => {
    expect(() => assertDayOpen("2025-12-31", "2026-01-01")).toThrow(
      PlanDayPassedError,
    );
    expect(() => assertDayOpen("2026-01-01", "2025-12-31")).not.toThrow();
  });
});

describe("assertTickable", () => {
  test("accepts today's meal, ticked or not", () => {
    expect(() => assertTickable({ date: TODAY }, TODAY)).not.toThrow();
  });

  test.each([YESTERDAY, TOMORROW])("refuses a meal on %s", (date) => {
    expect(() => assertTickable({ date }, TODAY)).toThrow(
      new PlannedMealNotTodayError(date),
    );
  });
});

describe("assertSwappable", () => {
  test("accepts today's unticked meal", () => {
    expect(() =>
      assertSwappable({ id: "p", date: TODAY, eaten: false }, TODAY),
    ).not.toThrow();
  });

  test.each([YESTERDAY, TOMORROW])("refuses a meal on %s", (date) => {
    expect(() =>
      assertSwappable({ id: "p", date, eaten: false }, TODAY),
    ).toThrow(PlannedMealNotTodayError);
  });

  test("refuses a ticked meal", () => {
    expect(() =>
      assertSwappable({ id: "p", date: TODAY, eaten: true }, TODAY),
    ).toThrow(new PlannedMealEatenError("p"));
  });

  test("reports the wrong day before the tick", () => {
    expect(() =>
      assertSwappable({ id: "p", date: TOMORROW, eaten: true }, TODAY),
    ).toThrow(PlannedMealNotTodayError);
  });
});
