import { afterAll, describe, expect, it } from "vitest"

import { db } from "@/src/server/db"
import { buildAcademicFixture } from "@/test/academic-fixture"
import { inRolledBackTransaction } from "@/test/db"
import { expectCode } from "@/test/errors"

import * as curriculum from "./curriculum"
import * as registration from "./registration"

afterAll(async () => {
  await db.$disconnect()
})

const DAY = 24 * 60 * 60 * 1000

describe("eligible courses", () => {
  it("lists offerings from the student's program, level and semester, including other departments", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const eligible = await registration.listEligibleOfferings(tx, actors.studentA, {
        semesterId: ids.semester,
      })

      expect(eligible.map((o) => o.id).sort()).toEqual(
        [ids.offeringA1, ids.offeringA2, ids.offeringB1].sort()
      )
      const byId = Object.fromEntries(eligible.map((o) => [o.id, o]))
      expect(byId[ids.offeringA1].requirementType).toBe("COMPULSORY")
      expect(byId[ids.offeringB1].requirementType).toBe("ELECTIVE")
      expect(byId[ids.offeringB1].course.departmentId).toBe(ids.deptB)
      expect(byId[ids.offeringA1].registrationStatus).toBeNull()
    })
  })

  it("uses each student's own program", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const eligible = await registration.listEligibleOfferings(tx, actors.studentB, {
        semesterId: ids.semester,
      })
      // Program B lists only the cross-listed course.
      expect(eligible.map((o) => o.id)).toEqual([ids.offeringB1])
    })
  })

  it("needs an enrollment and a student account", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        registration.listEligibleOfferings(tx, actors.studentNoEnrollment, { semesterId: ids.semester }),
        "NOT_FOUND"
      )
      await expectCode(
        registration.listEligibleOfferings(tx, actors.lecturerA, { semesterId: ids.semester }),
        "FORBIDDEN"
      )
      await expectCode(
        registration.listEligibleOfferings(tx, actors.studentA, { semesterId: "not-a-uuid" }),
        "VALIDATION"
      )
    })
  })
})

describe("registering", () => {
  it("registers several courses at once and totals the units", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const result = await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringA2, ids.offeringB1],
      })

      expect(result.changes).toEqual({ registered: 3, restored: 0, unchanged: 0 })
      expect(result.totalCreditUnits).toBe(3 + 2 + 3)
      expect(result.registrations.map((r) => r.status)).toEqual(["REGISTERED", "REGISTERED", "REGISTERED"])

      const mine = await registration.getMyRegistrations(tx, actors.studentA, { semesterId: ids.semester })
      expect(mine.totalCreditUnits).toBe(8)
      expect(mine.registrations).toHaveLength(3)
    })
  })

  it("rejects the whole request when one course is not eligible, saving nothing", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      // offeringA3 is a level-200 course; the student is in level 100.
      await expectCode(
        registration.registerCourses(tx, actors.studentA, {
          semesterId: ids.semester,
          offeringIds: [ids.offeringA1, ids.offeringA3],
        }),
        "VALIDATION"
      )
      expect(await tx.courseRegistration.count({ where: { enrollmentId: ids.enrollmentA } })).toBe(0)
    })
  })

  it("rejects duplicate selections within one request", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        registration.registerCourses(tx, actors.studentA, {
          semesterId: ids.semester,
          offeringIds: [ids.offeringA1, ids.offeringA1],
        }),
        "VALIDATION"
      )
      await expectCode(
        registration.registerCourses(tx, actors.studentA, { semesterId: ids.semester, offeringIds: [] }),
        "VALIDATION"
      )
      // Nothing was written by either rejected call.
      expect(await tx.courseRegistration.count({ where: { enrollmentId: ids.enrollmentA } })).toBe(0)
    })
  })

  it("is safe to repeat: no duplicate rows, nothing changes", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const request = { semesterId: ids.semester, offeringIds: [ids.offeringA1, ids.offeringA2] }

      await registration.registerCourses(tx, actors.studentA, request)
      const again = await registration.registerCourses(tx, actors.studentA, request)

      expect(again.changes).toEqual({ registered: 0, restored: 0, unchanged: 2 })
      expect(again.totalCreditUnits).toBe(5)
      expect(await tx.courseRegistration.count({ where: { enrollmentId: ids.enrollmentA } })).toBe(2)
    })
  })

  it("rejects a course offered in a different semester", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const second = await tx.semester.create({
        data: {
          sessionId: ids.session,
          number: 2,
          status: "ACTIVE",
          registrationOpensAt: new Date(Date.now() - DAY),
          registrationClosesAt: new Date(Date.now() + DAY),
        },
      })
      const other = await tx.courseOffering.create({
        data: { courseId: ids.courseA1, semesterId: second.id, creditUnits: 3 },
      })
      await expectCode(
        registration.registerCourses(tx, actors.studentA, {
          semesterId: ids.semester,
          offeringIds: [other.id],
        }),
        "VALIDATION"
      )
    })
  })

  it("reports an unknown offering", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        registration.registerCourses(tx, actors.studentA, {
          semesterId: ids.semester,
          offeringIds: [crypto.randomUUID()],
        }),
        "NOT_FOUND"
      )
    })
  })

  it("only registers the signed-in student, and only students", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      // There is no way to name another student: the actor is the only input.
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1],
        studentId: ids.studentA2,
        enrollmentId: ids.enrollmentA2,
      })
      expect(await tx.courseRegistration.count({ where: { enrollmentId: ids.enrollmentA2 } })).toBe(0)
      expect(await tx.courseRegistration.count({ where: { enrollmentId: ids.enrollmentA } })).toBe(1)

      for (const actor of [actors.lecturerA, actors.adminA, actors.superAdmin]) {
        await expectCode(
          registration.registerCourses(tx, actor, {
            semesterId: ids.semester,
            offeringIds: [ids.offeringA1],
          }),
          "FORBIDDEN"
        )
      }
      await expectCode(
        registration.registerCourses(tx, actors.studentNoEnrollment, {
          semesterId: ids.semester,
          offeringIds: [ids.offeringA1],
        }),
        "NOT_FOUND"
      )
    })
  })
})

describe("registration window", () => {
  it("is closed before it opens, after it closes, and when the semester is not active", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const request = { semesterId: ids.semester, offeringIds: [ids.offeringA1] }
      const now = Date.now()

      await expectCode(
        registration.registerCourses(tx, actors.studentA, request, { now: new Date(now - 5 * DAY) }),
        "CONFLICT"
      )
      await expectCode(
        registration.registerCourses(tx, actors.studentA, request, { now: new Date(now + 5 * DAY) }),
        "CONFLICT"
      )

      for (const status of ["PLANNED", "CLOSED"] as const) {
        await tx.semester.update({ where: { id: ids.semester }, data: { status } })
        await expectCode(registration.registerCourses(tx, actors.studentA, request), "CONFLICT")
      }
      expect(await tx.courseRegistration.count({ where: { enrollmentId: ids.enrollmentA } })).toBe(0)
    })
  })

  it("blocks withdrawal outside the window too", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1],
      })

      await expectCode(
        registration.withdrawCourse(
          tx,
          actors.studentA,
          { offeringId: ids.offeringA1 },
          { now: new Date(Date.now() + 5 * DAY) }
        ),
        "CONFLICT"
      )
      const row = await tx.courseRegistration.findFirstOrThrow({
        where: { enrollmentId: ids.enrollmentA },
      })
      expect(row.status).toBe("REGISTERED")
    })
  })
})

describe("withdrawing and re-registering", () => {
  it("withdraws, stops counting the units, and restores the same row", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringA2],
      })
      const original = await tx.courseRegistration.findFirstOrThrow({
        where: { enrollmentId: ids.enrollmentA, offeringId: ids.offeringA1 },
      })

      const afterWithdraw = await registration.withdrawCourse(tx, actors.studentA, {
        offeringId: ids.offeringA1,
      })
      expect(afterWithdraw.totalCreditUnits).toBe(2)
      expect(afterWithdraw.registrations.map((r) => r.offering.id)).toEqual([ids.offeringA2])

      const withdrawn = await tx.courseRegistration.findUniqueOrThrow({ where: { id: original.id } })
      expect(withdrawn.status).toBe("WITHDRAWN")
      expect(withdrawn.withdrawnAt).toBeInstanceOf(Date)

      const restored = await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1],
      })
      expect(restored.changes).toEqual({ registered: 0, restored: 1, unchanged: 0 })
      expect(restored.totalCreditUnits).toBe(5)

      // Same row, flipped back, with no leftover withdrawal time.
      const rows = await tx.courseRegistration.findMany({
        where: { enrollmentId: ids.enrollmentA, offeringId: ids.offeringA1 },
      })
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ id: original.id, status: "REGISTERED", withdrawnAt: null })
    })
  })

  it("treats a repeated withdrawal as already done", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1],
      })
      await registration.withdrawCourse(tx, actors.studentA, { offeringId: ids.offeringA1 })
      const again = await registration.withdrawCourse(tx, actors.studentA, { offeringId: ids.offeringA1 })
      expect(again.totalCreditUnits).toBe(0)
    })
  })

  it("never touches another student's registration", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1],
      })

      // Student A2 is enrolled in the same program but never registered for it.
      await expectCode(
        registration.withdrawCourse(tx, actors.studentA2, { offeringId: ids.offeringA1 }),
        "NOT_FOUND"
      )
      await expectCode(
        registration.withdrawCourse(tx, actors.studentNoEnrollment, { offeringId: ids.offeringA1 }),
        "NOT_FOUND"
      )
      await expectCode(
        registration.withdrawCourse(tx, actors.lecturerA, { offeringId: ids.offeringA1 }),
        "FORBIDDEN"
      )
      const row = await tx.courseRegistration.findFirstOrThrow({ where: { enrollmentId: ids.enrollmentA } })
      expect(row.status).toBe("REGISTERED")
    })
  })
})

describe("credit limit", () => {
  it("is not enforced unless the semester configures one", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const result = await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringA2, ids.offeringB1],
      })
      expect(result.totalCreditUnits).toBe(8)
    })
  })

  it("rejects a request that would exceed the configured limit, counting only registered units", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await tx.semester.update({ where: { id: ids.semester }, data: { maxCreditUnits: 5 } })

      await expectCode(
        registration.registerCourses(tx, actors.studentA, {
          semesterId: ids.semester,
          offeringIds: [ids.offeringA1, ids.offeringB1], // 3 + 3
        }),
        "CONFLICT"
      )
      expect(await tx.courseRegistration.count({ where: { enrollmentId: ids.enrollmentA } })).toBe(0)

      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringA2], // 3 + 2 = 5, exactly the limit
      })

      // Withdrawn units no longer count, so room is freed up.
      await registration.withdrawCourse(tx, actors.studentA, { offeringId: ids.offeringA1 })
      const result = await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringB1],
      })
      expect(result.totalCreditUnits).toBe(5)

      // Restoring the withdrawn course would now exceed the limit.
      await expectCode(
        registration.registerCourses(tx, actors.studentA, {
          semesterId: ids.semester,
          offeringIds: [ids.offeringA1],
        }),
        "CONFLICT"
      )
    })
  })
})

describe("database rules", () => {
  it("refuses a registration whose enrollment and offering are in different semesters", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ids } = await buildAcademicFixture(tx)
      const second = await tx.semester.create({
        data: {
          sessionId: ids.session,
          number: 2,
          registrationOpensAt: new Date(Date.now() - DAY),
          registrationClosesAt: new Date(Date.now() + DAY),
        },
      })
      const other = await tx.courseOffering.create({
        data: { courseId: ids.courseA1, semesterId: second.id, creditUnits: 3 },
      })
      await expect(
        tx.courseRegistration.create({
          data: { enrollmentId: ids.enrollmentA, offeringId: other.id, semesterId: ids.semester },
        })
      ).rejects.toThrow()
    })
  })

  it("refuses a duplicate registration row", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ids } = await buildAcademicFixture(tx)
      const row = {
        enrollmentId: ids.enrollmentA,
        offeringId: ids.offeringA1,
        semesterId: ids.semester,
      }
      await tx.courseRegistration.create({ data: row })
      await expect(tx.courseRegistration.create({ data: row })).rejects.toThrow()
    })
  })

  it("refuses a withdrawn registration without a withdrawal time", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ids } = await buildAcademicFixture(tx)
      await expect(
        tx.courseRegistration.create({
          data: {
            enrollmentId: ids.enrollmentA,
            offeringId: ids.offeringA1,
            semesterId: ids.semester,
            status: "WITHDRAWN",
          },
        })
      ).rejects.toThrow()
    })
  })

  it("protects registration history from deletion", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA2],
      })
      // Withdrawing keeps the row, so the offering stays protected.
      await registration.withdrawCourse(tx, actors.studentA, { offeringId: ids.offeringA2 })
      await expectCode(
        curriculum.deleteOffering(tx, actors.adminA, { id: ids.offeringA2 }),
        "CONFLICT"
      )
    })
  })
})

describe("class lists", () => {
  async function registerEveryone(tx: Parameters<typeof buildAcademicFixture>[0], f: Awaited<ReturnType<typeof buildAcademicFixture>>) {
    const { actors, ids } = f
    await registration.registerCourses(tx, actors.studentA, {
      semesterId: ids.semester,
      offeringIds: [ids.offeringA1, ids.offeringB1],
    })
    await registration.registerCourses(tx, actors.studentA2, {
      semesterId: ids.semester,
      offeringIds: [ids.offeringA1],
    })
    await registration.registerCourses(tx, actors.studentB, {
      semesterId: ids.semester,
      offeringIds: [ids.offeringB1],
    })
  }

  it("shows a lecturer the students of an offering assigned to them", async () => {
    await inRolledBackTransaction(async (tx) => {
      const f = await buildAcademicFixture(tx)
      await registerEveryone(tx, f)
      const { actors, ids } = f

      const list = await registration.getClassList(tx, actors.lecturerA, { offeringId: ids.offeringA1 })
      expect(list.students.map((s) => s.enrollment.student.id).sort()).toEqual(
        [ids.studentA, ids.studentA2].sort()
      )
      expect(list.students[0].enrollment.student.matricNumber).toBeTruthy()
    })
  })

  it("leaves out students who withdrew", async () => {
    await inRolledBackTransaction(async (tx) => {
      const f = await buildAcademicFixture(tx)
      await registerEveryone(tx, f)
      const { actors, ids } = f
      await registration.withdrawCourse(tx, actors.studentA2, { offeringId: ids.offeringA1 })

      const list = await registration.getClassList(tx, actors.lecturerA, { offeringId: ids.offeringA1 })
      expect(list.students.map((s) => s.enrollment.student.id)).toEqual([ids.studentA])
    })
  })

  it("refuses lecturers who are not assigned, even in the same department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const f = await buildAcademicFixture(tx)
      await registerEveryone(tx, f)
      const { actors, ids } = f

      await expectCode(
        registration.getClassList(tx, actors.lecturerA2, { offeringId: ids.offeringA1 }),
        "FORBIDDEN"
      )
      await expectCode(
        registration.getClassList(tx, actors.lecturerA, { offeringId: ids.offeringB1 }),
        "FORBIDDEN"
      )
      await expectCode(
        registration.getClassList(tx, actors.lecturerB, { offeringId: ids.offeringA1 }),
        "FORBIDDEN"
      )
      await expectCode(
        registration.getClassList(tx, actors.studentA, { offeringId: ids.offeringA1 }),
        "FORBIDDEN"
      )
      await expectCode(
        registration.getClassList(tx, actors.lecturerA, { offeringId: crypto.randomUUID() }),
        "NOT_FOUND"
      )
    })
  })

  it("follows course ownership for department admins and covers everything for super admins", async () => {
    await inRolledBackTransaction(async (tx) => {
      const f = await buildAcademicFixture(tx)
      await registerEveryone(tx, f)
      const { actors, ids } = f

      // The cross-listed course is owned by department B, so only B's admin sees its class list,
      // including the student who belongs to department A's program.
      const forB = await registration.getClassList(tx, actors.adminB, { offeringId: ids.offeringB1 })
      expect(forB.students.map((s) => s.enrollment.student.id).sort()).toEqual(
        [ids.studentA, ids.studentB].sort()
      )
      await expectCode(
        registration.getClassList(tx, actors.adminA, { offeringId: ids.offeringB1 }),
        "FORBIDDEN"
      )
      await expectCode(
        registration.getClassList(tx, actors.adminNone, { offeringId: ids.offeringA1 }),
        "FORBIDDEN"
      )
      await registration.getClassList(tx, actors.adminA, { offeringId: ids.offeringA1 })
      await registration.getClassList(tx, actors.superAdmin, { offeringId: ids.offeringB1 })
    })
  })
})

describe("registration reports", () => {
  it("shows a department admin only students enrolled in their department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringB1],
      })
      await registration.registerCourses(tx, actors.studentB, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringB1],
      })

      const studentsSeenBy = async (actor: Parameters<typeof registration.listRegistrations>[1], filters = {}) =>
        [
          ...new Set(
            (await registration.listRegistrations(tx, actor, filters)).items.map(
              (r) => r.enrollment.student.id
            )
          ),
        ].sort()

      // Student A's registration in the department-B course is still visible to A's admin,
      // because the student is enrolled in department A.
      const forA = await registration.listRegistrations(tx, actors.adminA, {})
      expect(forA.total).toBe(2)
      expect(await studentsSeenBy(actors.adminA)).toEqual([ids.studentA])

      expect(await studentsSeenBy(actors.adminB)).toEqual([ids.studentB])
      expect(await studentsSeenBy(actors.superAdmin)).toEqual([ids.studentA, ids.studentB].sort())
      expect(await studentsSeenBy(actors.superAdmin, { departmentId: ids.deptB })).toEqual([ids.studentB])
    })
  })

  it("filters and pages", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringA2, ids.offeringB1],
      })
      await registration.withdrawCourse(tx, actors.studentA, { offeringId: ids.offeringA2 })

      const page = await registration.listRegistrations(tx, actors.superAdmin, {
        semesterId: ids.semester,
        take: 2,
      })
      expect(page.items).toHaveLength(2)
      expect(page.total).toBe(3)

      const withdrawn = await registration.listRegistrations(tx, actors.superAdmin, {
        semesterId: ids.semester,
        status: "WITHDRAWN",
      })
      expect(withdrawn.items.map((r) => r.offering.id)).toEqual([ids.offeringA2])

      await expectCode(
        registration.listRegistrations(tx, actors.superAdmin, { take: 1000 }),
        "VALIDATION"
      )
    })
  })

  it("is closed to students, lecturers, other departments and unassigned admins", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      for (const actor of [actors.studentA, actors.lecturerA, actors.adminNone]) {
        await expectCode(registration.listRegistrations(tx, actor, {}), "FORBIDDEN")
      }
      await expectCode(
        registration.listRegistrations(tx, actors.adminA, { departmentId: ids.deptB }),
        "FORBIDDEN"
      )
    })
  })
})
