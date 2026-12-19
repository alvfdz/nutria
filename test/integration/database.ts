import { vi } from "vitest";

import type { Prisma } from "@/generated/prisma/client";
import { dbDateFromKey } from "@/lib/calendar/week";
import { getPrisma } from "@/lib/db/prisma";
import { goalsDefaults } from "@test/factories";

/** Empties every table, leaving the schema and its migration history. */
export async function emptyDatabase(): Promise<void> {
  const prisma = getPrisma();
  const tables = await prisma.$queryRaw<{ name: string }[]>`
    SELECT quote_ident(tablename) AS name FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;

  await prisma.$executeRawUnsafe(
    `TRUNCATE ${tables.map(({ name }) => name).join(", ")} CASCADE`,
  );
}

/**
 * Stores the Owner. There can only be one: the database refuses a second.
 *
 * @returns The Owner's id.
 */
export async function createOwner(): Promise<string> {
  const { id } = await getPrisma().user.create({
    data: { name: "Owner", email: "owner@example.com" },
  });

  return id;
}

/**
 * Stores a Budget with the default Meal Slots.
 *
 * @param userId The Owner's id.
 * @returns The ids of the Meal Slots, in order.
 */
export async function createSlots(userId: string): Promise<string[]> {
  const { slots, ...budget } = goalsDefaults;
  const goals = await getPrisma().goals.create({
    data: {
      ...budget,
      userId,
      slots: {
        create: slots.map((slot, index) => ({ ...slot, sortOrder: index })),
      },
    },
    include: { slots: { orderBy: { sortOrder: "asc" } } },
  });

  return goals.slots.map(({ id }) => id);
}

/**
 * Plans a Meal directly in the database, past days included, which the
 * repositories refuse.
 *
 * @param plan The Owner, the Meal, the Meal Slot and the `YYYY-MM-DD` day.
 * @param client Transaction to write in, when there is one.
 */
export async function planMealOn(
  plan: { userId: string; mealId: string; mealSlotId: string; day: string },
  client: Prisma.TransactionClient = getPrisma(),
): Promise<void> {
  const { day, ...ids } = plan;

  await client.planMeal.create({
    data: { ...ids, date: dbDateFromKey(day), sortOrder: 0 },
  });
}

/**
 * Runs an operation while another transaction holds an uncommitted write, and
 * commits that write only once the operation is waiting for it. This plays
 * out a race the same way every time: the operation's own checks can't see
 * the write, but its last step runs into it.
 *
 * @param write The write the other transaction makes.
 * @param operation The operation under test.
 * @returns How the operation ended.
 * @throws {Error} If the operation never waits for the write.
 */
export async function raceAgainst<T>(
  write: (tx: Prisma.TransactionClient) => Promise<unknown>,
  operation: () => Promise<T>,
): Promise<PromiseSettledResult<T>> {
  let settled!: Promise<PromiseSettledResult<T>[]>;

  await getPrisma().$transaction(async (tx) => {
    await write(tx);
    settled = Promise.allSettled([operation()]);
    await vi.waitFor(async () => {
      const [{ waiting }] = await getPrisma().$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
      `;
      if (waiting === 0) throw new Error("The operation isn't waiting yet");
    }, 3_000);
  });

  const [result] = await settled;
  return result;
}
