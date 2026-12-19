import "server-only"

import { getCurrentUser } from "@/src/server/auth/dal"
import type { Actor } from "@/src/server/authz/authorize"
import { runAction, type ActionResult } from "@/src/server/result"

/**
 * Runs a server-action body for the signed-in user and returns the shared
 * ActionResult. The actor always comes from the verified session, never from
 * anything the client submitted.
 */
export function withActor<T>(fn: (actor: Actor) => Promise<T>): Promise<ActionResult<T>> {
  return runAction(async () => {
    const user = await getCurrentUser()
    return fn({ id: user.id, role: user.role })
  })
}
