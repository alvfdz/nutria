import { describe, expect, test } from "vitest";

import { SIGN_UP_CLOSED } from "@/lib/auth/errors";
import { getPrisma } from "@/lib/db/prisma";
import { createIngredient } from "@/lib/ingredients/repository";
import { createMeal } from "@/lib/meals/repository";
import { ingredientDefaults } from "@test/factories";
import {
  connectClient,
  ownerCredentials,
  postAuth,
  signUpOwner,
} from "@test/integration/auth";
import {
  createOwner,
  createSlots,
  planMealOn,
  raceAgainst,
} from "@test/integration/database";

const someoneElse = {
  name: "Someone else",
  email: "else@example.com",
  password: "another long password",
};

describe("signing up", () => {
  test("creates the Owner, who can then sign in", async () => {
    const { userId } = await signUpOwner();

    const { email, password } = ownerCredentials;
    const response = await postAuth("/sign-in/email", { email, password });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      user: { id: userId, email },
    });
  });

  test("is closed once there is an Owner", async () => {
    await signUpOwner();

    const response = await postAuth("/sign-up/email", someoneElse);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      code: SIGN_UP_CLOSED,
    });
    expect(await getPrisma().user.count()).toBe(1);
  });

  test("lets only one of two simultaneous sign-ups through", async () => {
    const { name, email } = ownerCredentials;

    const result = await raceAgainst(
      (tx) => tx.user.create({ data: { name, email } }),
      () => postAuth("/sign-up/email", someoneElse),
    );

    expect(result).toMatchObject({ status: "fulfilled", value: { ok: false } });
    expect(await getPrisma().user.findMany()).toMatchObject([{ email }]);
    expect(await getPrisma().account.count()).toBe(0);
    expect(await getPrisma().session.count()).toBe(0);
  });
});

test("deleting an account ends its sessions and its Connected apps' access", async () => {
  const prisma = getPrisma();
  const { userId, cookie } = await signUpOwner();
  await connectClient(cookie, "Claude");

  await prisma.user.delete({ where: { id: userId } });

  expect(await prisma.account.count()).toBe(0);
  expect(await prisma.session.count()).toBe(0);
  expect(await prisma.oauthConsent.count()).toBe(0);
  expect(await prisma.oauthAccessToken.count()).toBe(0);
  expect(await prisma.oauthRefreshToken.count()).toBe(0);
});

test("deleting an account takes its Library, Budget and Planned meals with it", async () => {
  const prisma = getPrisma();
  const userId = await createOwner();
  const ingredient = await createIngredient(userId, ingredientDefaults);
  const meal = await createMeal(userId, {
    name: "Chicken",
    items: [{ ingredientId: ingredient.id, grams: 150 }],
  });
  const [mealSlotId] = await createSlots(userId);
  await planMealOn({ userId, mealId: meal.id, mealSlotId, day: "2026-01-31" });

  await prisma.user.delete({ where: { id: userId } });

  expect(await prisma.ingredient.count()).toBe(0);
  expect(await prisma.meal.count()).toBe(0);
  expect(await prisma.mealItem.count()).toBe(0);
  expect(await prisma.goals.count()).toBe(0);
  expect(await prisma.mealSlot.count()).toBe(0);
  expect(await prisma.planMeal.count()).toBe(0);
});
