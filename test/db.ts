import { expect } from "vitest"

import type { Db } from "@/src/server/authz/authorize"
import { db } from "@/src/server/db"

export type Tx = Db

class Rollback extends Error {}

/**
 * Runs `fn` inside a transaction that is always rolled back,
 * so tests never leave rows behind in the database.
 */
export async function inRolledBackTransaction(fn: (tx: Tx) => Promise<void>) {
  await expect(
    db.$transaction(
      async (tx) => {
        await fn(tx)
        throw new Rollback()
      },
      // Generous: fixtures issue dozens of statements to a remote database, and
      // several test files share it at once.
      { timeout: 90_000, maxWait: 30_000 }
    )
  ).rejects.toBeInstanceOf(Rollback)
}
