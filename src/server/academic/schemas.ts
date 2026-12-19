import * as z from "zod"

export const id = z.uuid({ error: "Invalid identifier." })

/** Short identifiers (faculty, program, course codes...) are stored upper-case. */
export const code = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, { error: "Enter a code." })
  .max(32, { error: "Code is too long." })

export const name = z
  .string()
  .trim()
  .min(1, { error: "Enter a name." })
  .max(200, { error: "Name is too long." })

export const semesterNumber = z.union([z.literal(1), z.literal(2)], {
  error: "Semester number must be 1 or 2.",
})

export const creditUnits = z
  .number({ error: "Credit units must be a number." })
  .int({ error: "Credit units must be a whole number." })
  .positive({ error: "Credit units must be greater than zero." })
  .max(100, { error: "Credit units are too large." })

/** A calendar date as YYYY-MM-DD, stored as a Postgres DATE. */
export const calendarDate = z.iso
  .date({ error: "Use the format YYYY-MM-DD." })
  .transform((value) => new Date(`${value}T00:00:00.000Z`))

/** An instant, as a Date or an ISO-8601 string with an offset. */
export const timestamp = z.union(
  [z.date(), z.iso.datetime({ offset: true }).transform((value) => new Date(value))],
  { error: "Use an ISO-8601 date and time." }
)

/** Reads and registrations are paged; 200 is the hard ceiling. */
export const pagination = z.object({
  skip: z.number().int().min(0).default(0),
  take: z.number().int().min(1).max(200).default(50),
})
