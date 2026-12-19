import { afterAll, describe, expect, it } from "vitest"

import { db } from "@/src/server/db"
import { buildAcademicFixture } from "@/test/academic-fixture"
import { inRolledBackTransaction } from "@/test/db"
import { expectCode } from "@/test/errors"

import { getDirectory } from "./directory"
import * as registration from "./registration"

afterAll(async () => {
  await db.$disconnect()
})

describe("directory", () => {
  it("gives a super admin every profile, and a department admin only their department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)
      const all = await getDirectory(tx, actors.superAdmin)
      const a = await getDirectory(tx, actors.adminA)
      const b = await getDirectory(tx, actors.adminB)

      const studentIds = (d: typeof all) => d.students.rows.map((r) => r.id)
      expect(studentIds(all)).toEqual(expect.arrayContaining([ids.userStudentA, ids.userStudentB]))
      expect(studentIds(a).sort()).toEqual(
        [ids.userStudentA, ids.userStudentA2, ids.userStudentNoEnrollment].sort()
      )
      expect(studentIds(b)).toEqual([ids.userStudentB])

      expect(a.lecturers.rows.map((r) => r.id).sort()).toEqual([ids.userLecturerA, ids.userLecturerA2].sort())
      expect(b.lecturers.rows.map((r) => r.id)).toEqual([ids.userLecturerB])

      expect(a.courses.rows.map((r) => r.code).sort()).toEqual(
        [`A1-${sfx}`, `A2-${sfx}`, `A3-${sfx}`].sort()
      )
      expect(b.courses.rows.map((r) => r.code)).toEqual([`B1-${sfx}`])

      expect(all.scope).toBe("university")
      expect(all.administrators).not.toBeNull()
      // Administrators are not visible to a department admin.
      expect(a.administrators).toBeNull()
      expect(a.scope).toBe("department")
    })
  })

  it("carries the detailed profile for a student", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1, ids.offeringB1],
      })

      const { students } = await getDirectory(tx, actors.adminA)
      const row = students.rows.find((r) => r.id === ids.userStudentA)!
      expect(row).toMatchObject({
        matricNumber: `MA-${sfx}`,
        program: `Program A (PA${sfx})`,
        department: "Department A",
        faculty: "Faculty",
        level: "100 Level",
        active: true,
        units: 6,
        courses: [`A1-${sfx}`, `B1-${sfx}`],
      })
      expect(row.entrySession).toBe(`S-${sfx}`)
      expect(row.joined).toMatch(/^\d{4}-\d{2}-\d{2}$/)

      // A student with no enrollment still lists, with no registrations.
      const none = students.rows.find((r) => r.id === ids.userStudentNoEnrollment)!
      expect(none).toMatchObject({ level: null, semester: null, units: 0, courses: [] })
    })
  })

  it("lists assigned courses for lecturers and offering details for courses", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)
      await registration.registerCourses(tx, actors.studentA, {
        semesterId: ids.semester,
        offeringIds: [ids.offeringA1],
      })
      // The fixture's semester is active, but another active one could already exist,
      // so make this one the most recently opened.
      await tx.semester.update({
        where: { id: ids.semester },
        data: { registrationOpensAt: new Date("2099-01-01T00:00:00Z"), registrationClosesAt: new Date("2099-02-01T00:00:00Z") },
      })

      const dir = await getDirectory(tx, actors.adminA)
      const lecturer = dir.lecturers.rows.find((r) => r.id === ids.userLecturerA)!
      expect(lecturer).toMatchObject({ staffNumber: `STA-${sfx}`, department: "Department A", courses: [`A1-${sfx}`] })

      const course = dir.courses.rows.find((r) => r.code === `A1-${sfx}`)!
      expect(course.offering?.registered).toBe(1)
      expect(course.offering?.lecturers).toEqual(["lecturera Fixture"])
      expect(course.programs).toEqual([`PA${sfx}`])
    })
  })

  it("is closed to students, lecturers and unassigned department admins", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors } = await buildAcademicFixture(tx)
      for (const actor of [actors.studentA, actors.lecturerA, actors.adminNone]) {
        await expectCode(getDirectory(tx, actor), "FORBIDDEN")
      }
    })
  })
})
