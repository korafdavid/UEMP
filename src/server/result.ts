import { AppError, mapDatabaseError, type ErrorCode, type FieldErrors } from "@/src/server/errors"

export type ActionError = { code: ErrorCode; message: string; fieldErrors?: FieldErrors }

/** The one response shape every academic server action returns. */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: ActionError }

/**
 * Runs an operation and converts expected failures (validation, permission,
 * missing record, conflict) into a result value. Anything unexpected, including
 * Next.js redirects thrown by the auth layer, propagates unchanged.
 */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (raw) {
    const err = mapDatabaseError(raw)
    if (err instanceof AppError) {
      return {
        ok: false,
        error: { code: err.code, message: err.message, fieldErrors: err.fieldErrors },
      }
    }
    throw err
  }
}
