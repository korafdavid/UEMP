import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { AppError } from "@/src/server/errors"
import { db } from "@/src/server/db"
import {
  buildAcademicFixture,
  destroyAcademicFixture,
  type AcademicFixture,
} from "@/test/academic-fixture"
import { expectCode } from "@/test/errors"

import * as registration from "./registration"

/**
 * These tests commit real rows, because row locks only matter between separate
 * transactions. Everything is created under a unique suffix and removed in
 * afterAll, even when an assertion fails.
 */
let fixture: AcademicFixture

beforeAll(async () => {
  fixture = await buildAcademicFixture(db)
  await db.semester.update({ where: { id: fixture.ids.semester }, data: { maxCreditUnits: 5 } })
}, 120_000)

afterAll(async () => {
  try {
    if (fixture) await destroyAcademicFixture(db, fixture)
  } finally {
    await db.$disconnect()
  }
}, 120_000)

const settledCodes = (results: PromiseSettledResult<unknown>[]) =>
  results.map((r) =>
    r.status === "fulfilled"
      ? "ok"
      : r.reason instanceof AppError
        ? r.reason.code
        : `unexpected: ${String(r.reason)}`
  )

describe("concurrent registration", () => {
  it("applies the credit limit consistently when two requests race", async () => {
    const { actors, ids } = fixture
    // 3 + 3 units against a limit of 5: serialised, exactly one can fit.
    const results = await Promise.allSettled([
      registration.registerCourses(db, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1],
      }),
      registration.registerCourses(db, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringB1],
      }),
    ])

    expect(settledCodes(results).sort()).toEqual(["CONFLICT", "ok"])
    const rows = await db.courseRegistration.findMany({
      where: { enrollmentId: ids.enrollmentA, status: "REGISTERED" },
      include: { offering: { select: { creditUnits: true } } },
    })
    expect(rows).toHaveLength(1)
    expect(rows.reduce((sum, r) => sum + r.offering.creditUnits, 0)).toBeLessThanOrEqual(5)
  }, 60_000)

  it("creates one row when identical requests arrive together", async () => {
    const { actors, ids } = fixture
    const request = { semesterId: ids.semester, offeringIds: [ids.offeringA2] }

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => registration.registerCourses(db, actors.studentA2, request))
    )

    expect(settledCodes(results)).toEqual(["ok", "ok", "ok", "ok", "ok"])
    expect(
      await db.courseRegistration.count({
        where: { enrollmentId: ids.enrollmentA2, offeringId: ids.offeringA2 },
      })
    ).toBe(1)
  }, 60_000)

  it("keeps a single consistent row when registering and withdrawing race", async () => {
    const { actors, ids } = fixture
    const register = () =>
      registration.registerCourses(db, actors.studentB, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringB1],
      })
    const withdraw = () =>
      registration.withdrawCourse(db, actors.studentB, { offeringId: ids.offeringB1 })

    await register()
    const results = await Promise.allSettled([withdraw(), register(), withdraw(), register(), withdraw()])

    // Every request resolves; none fails with a raw database error.
    expect(settledCodes(results).filter((code) => code !== "ok")).toEqual([])

    const rows = await db.courseRegistration.findMany({
      where: { enrollmentId: ids.enrollmentB, offeringId: ids.offeringB1 },
    })
    expect(rows).toHaveLength(1)
    // The row is internally consistent whichever request ran last.
    const [row] = rows
    expect(row.status === "REGISTERED" ? row.withdrawnAt === null : row.withdrawnAt !== null).toBe(true)

    const summary = await registration.getMyRegistrations(db, actors.studentB, {
      semesterId: ids.semester,
    })
    expect(summary.totalCreditUnits).toBe(row.status === "REGISTERED" ? 3 : 0)
  }, 60_000)
})

describe("atomic multi-course requests", () => {
  it("saves nothing when any course in the request is rejected", async () => {
    const { actors, ids } = fixture
    // offeringA3 is a level-200 course, so the whole request must fail.
    await expectCode(
      registration.registerCourses(db, actors.studentA2, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringA3],
      }),
      "VALIDATION"
    )
    expect(
      await db.courseRegistration.count({
        where: { enrollmentId: ids.enrollmentA2, offeringId: ids.offeringA1 },
      })
    ).toBe(0)
  }, 60_000)

  it("rolls back every row when the database rejects part of a request", async () => {
    const { actors, ids } = fixture
    // Bypass the eligibility check with a row the database itself will refuse:
    // the foreign key ties a registration to the semester of its enrollment.
    await expect(
      db.$transaction(async (tx) => {
        await tx.courseRegistration.create({
          data: {
            enrollmentId: ids.enrollmentA2,
            offeringId: ids.offeringA1,
            semesterId: ids.semester,
          },
        })
        await tx.$executeRaw`
          INSERT INTO course_registrations (enrollment_id, offering_id, semester_id)
          VALUES (${ids.enrollmentA2}::uuid, ${ids.offeringA3}::uuid, ${crypto.randomUUID()}::uuid)
        `
      })
    ).rejects.toThrow()

    expect(
      await db.courseRegistration.count({
        where: { enrollmentId: ids.enrollmentA2, offeringId: ids.offeringA1 },
      })
    ).toBe(0)
    // Sanity check that the service still works afterwards.
    await registration.registerCourses(db, actors.studentA2, {
      semesterId: ids.semester,
      offeringIds: [ids.offeringA1],
    })
  }, 60_000)
})
