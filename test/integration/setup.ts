import { afterAll, beforeEach, inject, vi } from "vitest";

import { getPrisma } from "@/lib/db/prisma";
import { emptyDatabase } from "./database";

// What `getPrisma()` connects to, whatever the shell or `.env*` files say.
process.env.DATABASE_URL = inject("testDatabaseUrl");
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "integration-tests-only-integration-tests";

// `connection()` only works while Next.js handles a request.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(),
}));

beforeEach(async () => {
  await emptyDatabase();
  // Better Auth stores the MCP endpoint's resource once, when it starts.
  delete (globalThis as { __nutriaAuth?: unknown }).__nutriaAuth;
});

afterAll(() => getPrisma().$disconnect());
