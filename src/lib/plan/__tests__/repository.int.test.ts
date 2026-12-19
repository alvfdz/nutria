import { beforeEach, describe, expect, test } from "vitest";

import { dbDateFromKey } from "@/lib/calendar/week";
import { getPrisma } from "@/lib/db/prisma";
import { createMeal } from "@/lib/meals/repository";
import {
  assignMeal,
  getPlannedMeal,
  getPlansForRange,
  getSlotPlanUsage,
  listPlansForSlot,
  movePlannedMeal,
  removePlannedMeal,
  setPlanMealEaten,
  swapPlannedMeal,
} from "@/lib/plan/repository";
import {
  createOwner,
  createSlots,
  planMealOn,
} from "@test/integration/database";

// A month's end, where a date shifted by a time zone changes month too.
const YESTERDAY = "2026-10-31";
const TODAY = "2026-11-01";
const TOMORROW = "2026-11-02";

let userId: string;
let soup: string;
let salad: string;
let breakfast: string;
let lunch: string;

beforeEach(async () => {
  userId = await createOwner();
  soup = (await createMeal(userId, { name: "Soup", items: [] })).id;
  salad = (await createMeal(userId, { name: "Salad", items: [] })).id;
  [breakfast, lunch] = await createSlots(userId);
});

/** Plans a Meal the way the app does, as if it were {@link TODAY}. */
function assign(day: string, slotId = breakfast, mealId = soup) {
  return assignMeal(userId, dbDateFromKey(day), slotId, mealId, TODAY);
}

/** Plans the soup yesterday, which only the database allows. */
async function planYesterday(): Promise<string> {
  await planMealOn({
    userId,
    mealId: soup,
    mealSlotId: breakfast,
    day: YESTERDAY,
  });
  const { id } = await getPrisma().planMeal.findFirstOrThrow({
    where: { date: dbDateFromKey(YESTERDAY) },
  });

  return id;
}

test("stores the calendar day itself, whatever the time zone", async () => {
  const id = await assign(TODAY);

  const rows = await getPrisma().$queryRaw`
    SELECT date::text AS day FROM plan_meals
  `;
  expect(rows).toEqual([{ day: TODAY }]);
  expect(await getPlannedMeal(userId, id)).toMatchObject({ date: TODAY });
});

test("reads a range with both its ends, by day and then by position", async () => {
  await planYesterday();
  const tomorrow = await assign(TOMORROW);
  const first = await assign(TODAY);
  const second = await assign(TODAY, breakfast, salad);
  await assign("2026-11-03");

  const plans = await getPlansForRange(
    userId,
    dbDateFromKey(TODAY),
    dbDateFromKey(TOMORROW),
  );

  expect(plans.map(({ id, sortOrder }) => [id, sortOrder])).toEqual([
    [first, 0],
    [second, 1],
    [tomorrow, 0],
  ]);
});

test("reports each slot's days once, with past plans apart", async () => {
  await planYesterday();
  await assign(TOMORROW);
  await assign(TODAY);
  await assign(TODAY, breakfast, salad);
  await assign(TOMORROW, lunch);

  expect(await getSlotPlanUsage(userId, TODAY)).toEqual({
    [breakfast]: { upcomingDays: [TODAY, TOMORROW], hasPastPlans: true },
    [lunch]: { upcomingDays: [TOMORROW], hasPastPlans: false },
  });
  expect(
    await listPlansForSlot(userId, breakfast, dbDateFromKey(TODAY)),
  ).toEqual([TODAY, TODAY, TOMORROW]);
});

test("moves a planned meal to the end of its new slot, unticked on another day", async () => {
  const id = await assign(TODAY);
  await assign(TOMORROW, lunch, salad);
  await setPlanMealEaten(userId, id, true, TODAY);

  await movePlannedMeal(userId, id, dbDateFromKey(TOMORROW), lunch, TODAY);

  expect(await getPlannedMeal(userId, id)).toMatchObject({
    date: TOMORROW,
    mealSlotId: lunch,
    sortOrder: 1,
    eaten: false,
  });
});

test("ticks, swaps and removes today's planned meal", async () => {
  const id = await assign(TODAY);

  await swapPlannedMeal(userId, id, salad, TODAY);
  await setPlanMealEaten(userId, id, true, TODAY);
  expect(await getPlannedMeal(userId, id)).toMatchObject({
    eaten: true,
    meal: { name: "Salad" },
  });

  await expect(swapPlannedMeal(userId, id, soup, TODAY)).rejects.toMatchObject({
    name: "PlannedMealEatenError",
  });

  await removePlannedMeal(userId, id, TODAY);
  expect(await getPlannedMeal(userId, id)).toBeNull();
});

describe("a planned meal on another day", () => {
  test("stays as it is once its day has passed", async () => {
    const id = await planYesterday();
    const before = await getPlannedMeal(userId, id);
    const passed = { name: "PlanDayPassedError", date: YESTERDAY };
    const notToday = { name: "PlannedMealNotTodayError", date: YESTERDAY };

    await expect(
      movePlannedMeal(userId, id, dbDateFromKey(TODAY), lunch, TODAY),
    ).rejects.toMatchObject(passed);
    await expect(removePlannedMeal(userId, id, TODAY)).rejects.toMatchObject(
      passed,
    );
    await expect(
      setPlanMealEaten(userId, id, true, TODAY),
    ).rejects.toMatchObject(notToday);
    await expect(
      swapPlannedMeal(userId, id, salad, TODAY),
    ).rejects.toMatchObject(notToday);

    expect(await getPlannedMeal(userId, id)).toEqual(before);
  });

  test("can't be ticked or swapped before its day comes", async () => {
    const id = await assign(TOMORROW);
    const before = await getPlannedMeal(userId, id);
    const notToday = { name: "PlannedMealNotTodayError", date: TOMORROW };

    await expect(
      setPlanMealEaten(userId, id, true, TODAY),
    ).rejects.toMatchObject(notToday);
    await expect(
      swapPlannedMeal(userId, id, salad, TODAY),
    ).rejects.toMatchObject(notToday);

    expect(await getPlannedMeal(userId, id)).toEqual(before);
  });
});
