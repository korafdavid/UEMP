import { afterAll, describe, expect, it } from "vitest"

import { db } from "@/src/server/db"
import { buildAcademicFixture } from "@/test/academic-fixture"
import { inRolledBackTransaction } from "@/test/db"
import { expectCode } from "@/test/errors"

import * as curriculum from "./curriculum"

afterAll(async () => {
  await db.$disconnect()
})

describe("course catalog", () => {
  it("keeps a department admin inside their own department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)

      const course = await curriculum.createCourse(tx, actors.adminA, {
        departmentId: ids.deptA,
        code: ` n1-${sfx}`,
        title: "New course",
        creditUnits: 3,
      })
      expect(course.code).toBe(`N1-${sfx}`)

      await expectCode(
        curriculum.createCourse(tx, actors.adminA, {
          departmentId: ids.deptB,
          code: `N2-${sfx}`,
          title: "Other department",
          creditUnits: 3,
        }),
        "FORBIDDEN"
      )
      await expectCode(
        curriculum.updateCourse(tx, actors.adminA, { id: ids.courseB1, title: "Hijacked" }),
        "FORBIDDEN"
      )
      await expectCode(curriculum.deleteCourse(tx, actors.adminB, { id: ids.courseA1 }), "FORBIDDEN")
      await expectCode(
        curriculum.createCourse(tx, actors.lecturerA, {
          departmentId: ids.deptA,
          code: `N3-${sfx}`,
          title: "Lecturer",
          creditUnits: 3,
        }),
        "FORBIDDEN"
      )
    })
  })

  it("rejects non-positive and fractional credit units", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)
      for (const creditUnits of [0, -1, 2.5, "3"]) {
        await expectCode(
          curriculum.createCourse(tx, actors.adminA, {
            departmentId: ids.deptA,
            code: `U-${sfx}`,
            title: "Bad units",
            creditUnits,
          }),
          "VALIDATION"
        )
      }
    })
  })

  it("makes the database refuse non-positive credit units", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ids, sfx } = await buildAcademicFixture(tx)
      await expect(
        tx.course.create({
          data: { departmentId: ids.deptA, code: `Z-${sfx}`, title: "Zero", creditUnits: 0 },
        })
      ).rejects.toThrow()
    })
  })
})

describe("program curricula", () => {
  it("accepts courses owned by another department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      // courseB1 belongs to department B but is added to program A's level 200.
      const row = await curriculum.addProgramCourse(tx, actors.adminA, {
        programId: ids.programA,
        courseId: ids.courseB1,
        levelId: ids.level200,
        semesterNumber: 2,
        requirementType: "ELECTIVE",
      })
      expect(row.courseId).toBe(ids.courseB1)
    })
  })

  it("rejects a level the program does not offer", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      // Level 200 exists, but program B only offers level 100.
      await expectCode(
        curriculum.addProgramCourse(tx, actors.adminB, {
          programId: ids.programB,
          courseId: ids.courseB1,
          levelId: ids.level200,
          semesterNumber: 1,
          requirementType: "COMPULSORY",
        }),
        "VALIDATION"
      )
    })
  })

  it("is managed by the program's department only", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        curriculum.addProgramCourse(tx, actors.adminB, {
          programId: ids.programA,
          courseId: ids.courseA1,
          levelId: ids.level200,
          semesterNumber: 2,
          requirementType: "ELECTIVE",
        }),
        "FORBIDDEN"
      )
      await expectCode(
        curriculum.addProgramCourse(tx, actors.adminA, {
          programId: ids.programA,
          courseId: ids.courseA1,
          levelId: ids.level200,
          semesterNumber: 3,
          requirementType: "ELECTIVE",
        }),
        "VALIDATION"
      )
    })
  })

  it("rejects the same course twice for the same program, level and semester", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        curriculum.addProgramCourse(tx, actors.adminA, {
          programId: ids.programA,
          courseId: ids.courseA1,
          levelId: ids.level100,
          semesterNumber: 1,
          requirementType: "ELECTIVE",
        }),
        "CONFLICT"
      )
    })
  })
})

describe("course offerings", () => {
  it("copies credit units and keeps them when the catalog changes", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const second = await tx.semester.create({
        data: {
          sessionId: ids.session,
          number: 2,
          registrationOpensAt: new Date("2027-01-01T00:00:00Z"),
          registrationClosesAt: new Date("2027-02-01T00:00:00Z"),
        },
      })

      const offering = await curriculum.createOffering(tx, actors.adminA, {
        courseId: ids.courseA1,
        semesterId: second.id,
      })
      expect(offering.creditUnits).toBe(3)

      await curriculum.updateCourse(tx, actors.adminA, { id: ids.courseA1, creditUnits: 6 })

      const after = await tx.courseOffering.findUniqueOrThrow({ where: { id: offering.id } })
      expect(after.creditUnits).toBe(3)
      // And the original offering is untouched too.
      const original = await tx.courseOffering.findUniqueOrThrow({ where: { id: ids.offeringA1 } })
      expect(original.creditUnits).toBe(3)
    })
  })

  it("belongs to the department that owns the course", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const second = await tx.semester.create({
        data: {
          sessionId: ids.session,
          number: 2,
          registrationOpensAt: new Date("2027-01-01T00:00:00Z"),
          registrationClosesAt: new Date("2027-02-01T00:00:00Z"),
        },
      })
      await expectCode(
        curriculum.createOffering(tx, actors.adminB, { courseId: ids.courseA1, semesterId: second.id }),
        "FORBIDDEN"
      )
      // Department B may offer its own course, even though program A lists it.
      await curriculum.createOffering(tx, actors.adminB, {
        courseId: ids.courseB1,
        semesterId: second.id,
      })
    })
  })

  it("rejects a second offering of a course in the same semester", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        curriculum.createOffering(tx, actors.adminA, {
          courseId: ids.courseA1,
          semesterId: ids.semester,
        }),
        "CONFLICT"
      )
    })
  })

  it("lists only the offerings a department admin may see", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const codes = async (actor: Parameters<typeof curriculum.listOfferings>[1], extra = {}) =>
        (await curriculum.listOfferings(tx, actor, { semesterId: ids.semester, ...extra }))
          .map((o) => o.id)
          .sort()

      expect(await codes(actors.adminA)).toEqual(
        [ids.offeringA1, ids.offeringA2, ids.offeringA3].sort()
      )
      expect(await codes(actors.adminB)).toEqual([ids.offeringB1])
      expect(await codes(actors.superAdmin)).toHaveLength(4)
      expect(await codes(actors.superAdmin, { departmentId: ids.deptB })).toEqual([ids.offeringB1])

      await expectCode(
        curriculum.listOfferings(tx, actors.adminA, { semesterId: ids.semester, departmentId: ids.deptB }),
        "FORBIDDEN"
      )
      await expectCode(
        curriculum.listOfferings(tx, actors.studentA, { semesterId: ids.semester }),
        "FORBIDDEN"
      )
      await expectCode(
        curriculum.listOfferings(tx, actors.adminNone, { semesterId: ids.semester }),
        "FORBIDDEN"
      )
    })
  })
})

describe("lecturer allocation", () => {
  it("lets a department admin assign lecturers from their own department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)

      await curriculum.assignLecturer(tx, actors.adminA, {
        offeringId: ids.offeringA2,
        lecturerId: ids.lecturerA,
      })
      // Several lecturers may share an offering, and repeating a call changes nothing.
      await curriculum.assignLecturer(tx, actors.adminA, {
        offeringId: ids.offeringA2,
        lecturerId: ids.lecturerA2,
      })
      await curriculum.assignLecturer(tx, actors.adminA, {
        offeringId: ids.offeringA2,
        lecturerId: ids.lecturerA2,
      })
      expect(await tx.courseLecturer.count({ where: { offeringId: ids.offeringA2 } })).toBe(2)
    })
  })

  it("refuses lecturers from another department and offerings of another department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)

      // Lecturer B is in department B; the offering is owned by department A.
      await expectCode(
        curriculum.assignLecturer(tx, actors.adminA, {
          offeringId: ids.offeringA2,
          lecturerId: ids.lecturerB,
        }),
        "FORBIDDEN"
      )
      // Admin B cannot allocate on department A's offering, not even its own lecturer.
      await expectCode(
        curriculum.assignLecturer(tx, actors.adminB, {
          offeringId: ids.offeringA2,
          lecturerId: ids.lecturerB,
        }),
        "FORBIDDEN"
      )
      await expectCode(
        curriculum.assignLecturer(tx, actors.lecturerA, {
          offeringId: ids.offeringA2,
          lecturerId: ids.lecturerA,
        }),
        "FORBIDDEN"
      )
      expect(await tx.courseLecturer.count({ where: { offeringId: ids.offeringA2 } })).toBe(0)
    })
  })

  it("lets a super admin allocate across departments", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await curriculum.assignLecturer(tx, actors.superAdmin, {
        offeringId: ids.offeringA2,
        lecturerId: ids.lecturerB,
      })
      expect(
        await tx.courseLecturer.count({
          where: { offeringId: ids.offeringA2, lecturerId: ids.lecturerB },
        })
      ).toBe(1)
    })
  })

  it("unassigns, and reports a missing allocation", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await curriculum.unassignLecturer(tx, actors.adminA, {
        offeringId: ids.offeringA1,
        lecturerId: ids.lecturerA,
      })
      expect(await tx.courseLecturer.count({ where: { offeringId: ids.offeringA1 } })).toBe(0)
      await expectCode(
        curriculum.unassignLecturer(tx, actors.adminA, {
          offeringId: ids.offeringA1,
          lecturerId: ids.lecturerA,
        }),
        "NOT_FOUND"
      )
      await expectCode(
        curriculum.unassignLecturer(tx, actors.adminB, {
          offeringId: ids.offeringA1,
          lecturerId: ids.lecturerA,
        }),
        "FORBIDDEN"
      )
    })
  })

  it("shows a lecturer only the offerings assigned to them", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      const mine = await curriculum.listMyOfferings(tx, actors.lecturerA, { semesterId: ids.semester })
      expect(mine.map((o) => o.id)).toEqual([ids.offeringA1])

      const none = await curriculum.listMyOfferings(tx, actors.lecturerA2, { semesterId: ids.semester })
      expect(none).toEqual([])

      await expectCode(
        curriculum.listMyOfferings(tx, actors.studentA, { semesterId: ids.semester }),
        "FORBIDDEN"
      )
    })
  })
})
