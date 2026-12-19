import { afterAll, describe, expect, it } from "vitest"

import { db } from "@/src/server/db"
import { buildAcademicFixture } from "@/test/academic-fixture"
import { inRolledBackTransaction } from "@/test/db"
import { expectCode } from "@/test/errors"

import * as registration from "./registration"
import { getDashboardStats } from "./stats"

afterAll(async () => {
  await db.$disconnect()
})

describe("dashboard stats", () => {
  it("counts the whole university for a super admin and one department for its admin", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      // Other data may exist in the database, so compare against a baseline.
      const before = await getDashboardStats(tx, actors.superAdmin)

      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringB1],
      })

      const a = await getDashboardStats(tx, actors.adminA)
      expect(a).toMatchObject({
        scope: "department",
        // studentA, studentA2 and studentNoEnrollment are in program A.
        students: 3,
        lecturers: 2,
        courses: 3,
        groups: 1,
        registrations: 2,
      })

      const b = await getDashboardStats(tx, actors.adminB)
      expect(b).toMatchObject({ students: 1, lecturers: 1, courses: 1, registrations: 0 })

      const all = await getDashboardStats(tx, actors.superAdmin)
      expect(all.scope).toBe("university")
      expect(all.registrations).toBe(before.registrations + 2)
      expect(all.students).toBe(before.students)
      expect(all.courses).toBe(before.courses)
    })
  })

  it("leaves out deactivated accounts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const before = await getDashboardStats(tx, actors.adminA)
      await tx.user.update({ where: { id: ids.userStudentA }, data: { isActive: false } })
      await tx.user.update({ where: { id: ids.userLecturerA }, data: { isActive: false } })
      const after = await getDashboardStats(tx, actors.adminA)
      expect(after.students).toBe(before.students - 1)
      expect(after.lecturers).toBe(before.lecturers - 1)
    })
  })

  it("is closed to everyone but administrators with a department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors } = await buildAcademicFixture(tx)
      for (const actor of [actors.studentA, actors.lecturerA, actors.adminNone]) {
        await expectCode(getDashboardStats(tx, actor), "FORBIDDEN")
      }
    })
  })
})
