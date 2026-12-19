import { beforeEach, describe, expect, test } from "vitest";

import { addDays, todayKey } from "@/lib/calendar/week";
import { getPrisma } from "@/lib/db/prisma";
import { getGoals, saveGoals } from "@/lib/goals/repository";
import type { Goals } from "@/lib/goals/types";
import { createMeal } from "@/lib/meals/repository";
import { goalsDefaults } from "@test/factories";
import {
  createOwner,
  planMealOn,
  raceAgainst,
} from "@test/integration/database";

let userId: string;

beforeEach(async () => {
  userId = await createOwner();
});

/** The slots of a stored Budget, as the form submits them back. */
function submittedSlots(goals: Goals) {
  return goals.slots.map(({ id, name, percent }) => ({
    slotId: id,
    name,
    percent,
  }));
}

describe("saveGoals", () => {
  test("reorders, renames, adds and removes slots in one save, keeping their ids", async () => {
    const saved = await saveGoals(userId, goalsDefaults);
    const [breakfast, , dinner] = submittedSlots(saved);

    await saveGoals(userId, {
      ...goalsDefaults,
      calories: 2150.5,
      slots: [
        { ...dinner, name: "Supper" },
        { name: "Snack", percent: 40 },
        breakfast,
      ],
    });

    const goals = await getGoals(userId);
    expect(goals).toMatchObject({
      id: saved.id,
      calories: 2150.5,
      slots: [
        { id: dinner.slotId, name: "Supper", sortOrder: 0 },
        { name: "Snack", sortOrder: 1 },
        { id: breakfast.slotId, name: "Breakfast", sortOrder: 2 },
      ],
    });
    expect(goals?.slots).toHaveLength(3);
  });

  test("keeps one Budget, the last one saved, when two first saves race", async () => {
    const result = await raceAgainst(
      (tx) =>
        tx.goals.create({
          data: {
            userId,
            calories: 1500,
            proteinPct: 30,
            carbsPct: 40,
            fatPct: 30,
            slots: { create: { name: "Brunch", percent: 100, sortOrder: 0 } },
          },
        }),
      () => saveGoals(userId, goalsDefaults),
    );

    expect(result.status).toBe("fulfilled");
    expect(await getPrisma().goals.count()).toBe(1);
    expect(await getGoals(userId)).toMatchObject({
      calories: goalsDefaults.calories,
      slots: goalsDefaults.slots,
    });
  });

  test("changes nothing when it fails halfway", async () => {
    const saved = await saveGoals(userId, goalsDefaults);
    const slots = submittedSlots(saved);

    const result = await raceAgainst(
      (tx) => tx.mealSlot.delete({ where: { id: slots[2].slotId } }),
      () =>
        saveGoals(userId, {
          ...goalsDefaults,
          calories: 3000,
          slots: slots.toReversed(),
        }),
    );

    expect(result.status).toBe("rejected");
    expect(await getGoals(userId)).toMatchObject({
      calories: goalsDefaults.calories,
      slots: [
        { name: "Breakfast", sortOrder: 0 },
        { name: "Lunch", sortOrder: 1 },
      ],
    });
  });

  test("removing a slot takes its past plans with it", async () => {
    const [first, second, dinner] = submittedSlots(
      await saveGoals(userId, goalsDefaults),
    );
    const meal = await createMeal(userId, { name: "Soup", items: [] });
    await planMealOn({
      userId,
      mealId: meal.id,
      mealSlotId: dinner.slotId,
      day: addDays(todayKey(), -1),
    });

    await saveGoals(userId, { ...goalsDefaults, slots: [first, second] });

    expect((await getGoals(userId))?.slots).toHaveLength(2);
    expect(await getPrisma().planMeal.count()).toBe(0);
  });

  test("keeps a slot, and the plan, when a meal is planned in it meanwhile", async () => {
    const [first, second, dinner] = submittedSlots(
      await saveGoals(userId, goalsDefaults),
    );
    const meal = await createMeal(userId, { name: "Soup", items: [] });
    const today = todayKey();

    const result = await raceAgainst(
      (tx) =>
        planMealOn(
          { userId, mealId: meal.id, mealSlotId: dinner.slotId, day: today },
          tx,
        ),
      () => saveGoals(userId, { ...goalsDefaults, slots: [first, second] }),
    );

    expect(result).toMatchObject({
      status: "rejected",
      reason: { name: "SlotInUseError", slotName: "Dinner", dayKeys: [today] },
    });
    expect((await getGoals(userId))?.slots).toHaveLength(3);
    expect(await getPrisma().planMeal.count()).toBe(1);
  });
});
