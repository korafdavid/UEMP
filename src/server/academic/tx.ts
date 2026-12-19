import type { Db } from "@/src/server/authz/authorize"

/** Either the real client (can open transactions) or a client already inside one. */
export type Database =
  | Db
  | (Db & {
      $transaction<R>(
        fn: (tx: Db) => Promise<R>,
        options?: { maxWait?: number; timeout?: number }
      ): Promise<R>
    })

/**
 * Runs `fn` atomically. With the real client this opens a transaction; when the
 * caller already holds one (for example a test transaction) it joins it.
 */
export function inTransaction<R>(client: Database, fn: (tx: Db) => Promise<R>): Promise<R> {
  if ("$transaction" in client) {
    return client.$transaction(fn, { maxWait: 10_000, timeout: 20_000 })
  }
  return fn(client)
}
