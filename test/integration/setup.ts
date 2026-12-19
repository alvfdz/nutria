import { afterAll, beforeEach, inject, vi } from "vitest";

import { getPrisma } from "@/lib/db/prisma";
import { emptyDatabase } from "./database";

// What `getPrisma()` connects to, whatever the shell or `.env*` files say.
process.env.DATABASE_URL = inject("testDatabaseUrl");

// `connection()` only works while Next.js handles a request.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(),
}));

beforeEach(emptyDatabase);

afterAll(() => getPrisma().$disconnect());
