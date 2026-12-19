import { expect } from "vitest"

import { AppError, type ErrorCode } from "@/src/server/errors"

/** Asserts that the promise rejects with an AppError carrying the given code. */
export async function expectCode(promise: Promise<unknown>, code: ErrorCode) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err
  )
  expect(error, `expected ${code}, but the call succeeded`).not.toBeNull()
  expect(error).toBeInstanceOf(AppError)
  expect((error as AppError).code).toBe(code)
}
