import { expect, test } from "vitest";

import {
  deleteUnconsentedClients,
  UNCONSENTED_CLIENT_TTL_MS,
} from "@/lib/ai-assistants/repository";
import { getPrisma } from "@/lib/db/prisma";
import {
  connectClient,
  registerClient,
  signUpOwner,
} from "@test/integration/auth";

test("cleans up old registrations nobody approved, and nothing else", async () => {
  const prisma = getPrisma();
  const { cookie } = await signUpOwner();
  const connected = await connectClient(cookie, "Connected");
  // It had tokens once, so its registration stays for reconnecting.
  const revoked = await connectClient(cookie, "Revoked");
  await prisma.oauthConsent.deleteMany({
    where: { clientId: revoked.clientId },
  });
  const abandoned = await registerClient("Abandoned");
  const recent = await registerClient("Recent");
  await prisma.oauthClient.updateMany({
    where: { clientId: { not: recent } },
    data: { createdAt: new Date(Date.now() - UNCONSENTED_CLIENT_TTL_MS - 1) },
  });

  expect(await deleteUnconsentedClients()).toBe(1);

  const left = await prisma.oauthClient.findMany();
  const ids = left.map(({ clientId }) => clientId);
  expect(ids).not.toContain(abandoned);
  expect(ids.toSorted()).toEqual(
    [connected.clientId, revoked.clientId, recent].toSorted(),
  );
});
