import * as z from "zod"

import { Prisma } from "@/src/generated/prisma/client"

export type ErrorCode = "VALIDATION" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT"

export type FieldErrors = Record<string, string[] | undefined>

/** Expected failures. Everything else is a bug and is allowed to throw. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fieldErrors?: FieldErrors
  ) {
    super(message)
    this.name = "AppError"
  }
}

export const validationError = (message: string, fieldErrors?: FieldErrors) =>
  new AppError("VALIDATION", message, fieldErrors)
export const forbidden = (message = "You do not have access to this resource.") =>
  new AppError("FORBIDDEN", message)
export const notFound = (what: string) => new AppError("NOT_FOUND", `${what} was not found.`)
export const conflict = (message: string) => new AppError("CONFLICT", message)

/** Narrows a nullable lookup, throwing NOT_FOUND when the record is missing. */
export function found<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw notFound(what)
  return value
}

/** Validates untrusted input, throwing a VALIDATION error with per-field messages. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  const flat = z.flattenError(parsed.error)
  throw validationError("The submitted data is invalid.", {
    ...flat.fieldErrors,
    ...(flat.formErrors.length ? { _form: flat.formErrors } : {}),
  })
}

/**
 * Translates database constraint failures into the shared error vocabulary.
 * Unknown errors are re-thrown untouched.
 */
export function mapDatabaseError(err: unknown): unknown {
  if (err instanceof AppError) return err
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case "P2002":
        return conflict("A record with the same unique value already exists.")
      case "P2003":
        return conflict(
          "The record is referenced by other records (or references one that does not exist)."
        )
      case "P2004":
        return validationError("The data violates a database rule.")
      case "P2025":
        return notFound("The record")
    }
  }
  return err
}

/** Runs `fn`, converting known database failures into AppErrors. */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    throw mapDatabaseError(err)
  }
}
