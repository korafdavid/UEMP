import { afterAll, describe, expect, it } from "vitest"

import { hasPermission } from "@/src/server/authz/authorize"
import {
  ALL_PERMISSION_CODES,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  UNIVERSITY_ONLY_PERMISSIONS,
} from "@/src/server/authz/permissions"
import { seedPermissions } from "@/src/server/authz/seed"
import { db } from "@/src/server/db"
import { buildAcademicFixture } from "@/test/academic-fixture"
import { inRolledBackTransaction } from "@/test/db"
import { expectCode } from "@/test/errors"

import * as profiles from "./profiles"
import * as structure from "./structure"

afterAll(async () => {
  await db.$disconnect()
})

const roles = ["STUDENT", "LECTURER", "DEPARTMENT_ADMIN", "SUPER_ADMIN"] as const

describe("permission seeding", () => {
  it("is idempotent: rerunning creates no duplicates", async () => {
    await inRolledBackTransaction(async (tx) => {
      await seedPermissions(tx)
      const counts = async () => ({
        permissions: await tx.permission.count(),
        mappings: await tx.rolePermission.count(),
      })
      const first = await counts()
      await seedPermissions(tx)
      await seedPermissions(tx)
      expect(await counts()).toEqual(first)
      expect(first.permissions).toBeGreaterThanOrEqual(ALL_PERMISSION_CODES.length)
    })
  })

  it("grants every role at least its default permissions", async () => {
    await inRolledBackTransaction(async (tx) => {
      await seedPermissions(tx)
      // A super admin may have added extra mappings, so check that every default
      // is present rather than demanding an exact match with the live table.
      for (const role of roles) {
        for (const code of DEFAULT_ROLE_PERMISSIONS[role]) {
          expect(await hasPermission(tx, { id: "ignored", role }, code), `${role} / ${code}`).toBe(true)
        }
      }
    })
  })

  it("defines exactly the intended permissions for each role", () => {
    const P = PERMISSIONS
    expect([...DEFAULT_ROLE_PERMISSIONS.STUDENT].sort()).toEqual(
      [
        P.PROFILE_VIEW_OWN,
        P.PROFILE_UPDATE_OWN,
        P.ELIGIBLE_COURSES_VIEW,
        P.REGISTRATION_CREATE,
        P.REGISTRATION_WITHDRAW,
        P.REGISTRATION_VIEW_OWN,
      ].sort()
    )
    expect([...DEFAULT_ROLE_PERMISSIONS.LECTURER].sort()).toEqual(
      [P.PROFILE_VIEW_OWN, P.PROFILE_UPDATE_OWN, P.CLASSLIST_VIEW_ASSIGNED].sort()
    )
    // Department admins manage their department but never the university-wide records.
    expect(DEFAULT_ROLE_PERMISSIONS.DEPARTMENT_ADMIN).toContain(P.OFFERING_ASSIGN_LECTURER)
    expect(DEFAULT_ROLE_PERMISSIONS.DEPARTMENT_ADMIN).toContain(P.REGISTRATION_VIEW_DEPARTMENT)
    expect(DEFAULT_ROLE_PERMISSIONS.DEPARTMENT_ADMIN).not.toContain(P.REGISTRATION_CREATE)
    // Super admins hold everything.
    expect([...DEFAULT_ROLE_PERMISSIONS.SUPER_ADMIN].sort()).toEqual([...ALL_PERMISSION_CODES].sort())
  })

  it("denies a student the permissions of other roles", async () => {
    await inRolledBackTransaction(async (tx) => {
      await seedPermissions(tx)
      const student = { id: "ignored", role: "STUDENT" as const }
      for (const code of [
        PERMISSIONS.PROGRAM_MANAGE,
        PERMISSIONS.OFFERING_ASSIGN_LECTURER,
        PERMISSIONS.CLASSLIST_VIEW_ASSIGNED,
        PERMISSIONS.REGISTRATION_VIEW_UNIVERSITY,
        PERMISSIONS.ROLE_PERMISSION_MANAGE,
      ]) {
        expect(await hasPermission(tx, student, code), code).toBe(false)
      }
    })
  })

  it("keeps university-wide permissions away from every role but SUPER_ADMIN", () => {
    for (const role of ["STUDENT", "LECTURER", "DEPARTMENT_ADMIN"] as const) {
      for (const code of UNIVERSITY_ONLY_PERMISSIONS) {
        expect(DEFAULT_ROLE_PERMISSIONS[role]).not.toContain(code)
      }
    }
  })
})

describe("university-only records", () => {
  it("lets a super admin manage faculties, departments, sessions and semesters", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, sfx } = await buildAcademicFixture(tx)
      const admin = actors.superAdmin

      const faculty = await structure.createFaculty(tx, admin, { code: `nf${sfx}`, name: "New faculty" })
      expect(faculty.code).toBe(`NF${sfx}`)

      const department = await structure.createDepartment(tx, admin, {
        facultyId: faculty.id,
        code: `nd${sfx}`,
        name: "New department",
      })
      expect(department.facultyId).toBe(faculty.id)

      const session = await structure.createSession(tx, admin, {
        name: `N-${sfx}`,
        startsOn: "2030-09-01",
        endsOn: "2031-07-31",
      })
      const semester = await structure.createSemester(tx, admin, {
        sessionId: session.id,
        number: 2,
        registrationOpensAt: "2031-01-01T00:00:00Z",
        registrationClosesAt: "2031-02-01T00:00:00Z",
      })
      expect(semester.status).toBe("PLANNED")
      expect(semester.maxCreditUnits).toBeNull()
    })
  })

  it("refuses students, lecturers and department admins", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)

      for (const actor of [actors.studentA, actors.lecturerA, actors.adminA]) {
        await expectCode(structure.createFaculty(tx, actor, { code: `X${sfx}`, name: "No" }), "FORBIDDEN")
        await expectCode(
          structure.createDepartment(tx, actor, { facultyId: ids.faculty, code: `Y${sfx}`, name: "No" }),
          "FORBIDDEN"
        )
        await expectCode(
          structure.createSession(tx, actor, { name: "no", startsOn: "2030-01-01", endsOn: "2030-12-31" }),
          "FORBIDDEN"
        )
        await expectCode(
          structure.updateSemester(tx, actor, { id: ids.semester, status: "CLOSED" }),
          "FORBIDDEN"
        )
        await expectCode(structure.listRolePermissions(tx, actor), "FORBIDDEN")
      }
    })
  })

  it("cannot be unlocked by editing the role mapping", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, sfx } = await buildAcademicFixture(tx)
      const permission = await tx.permission.findUniqueOrThrow({
        where: { code: PERMISSIONS.FACULTY_MANAGE },
      })
      await tx.rolePermission.create({
        data: { role: "DEPARTMENT_ADMIN", permissionId: permission.id },
      })

      await expectCode(
        structure.createFaculty(tx, actors.adminA, { code: `Z${sfx}`, name: "Sneaky" }),
        "FORBIDDEN"
      )
    })
  })

  it("rejects a bad session range and a bad registration window", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)

      await expectCode(
        structure.createSession(tx, actors.superAdmin, {
          name: `Bad-${sfx}`,
          startsOn: "2030-09-01",
          endsOn: "2030-09-01",
        }),
        "VALIDATION"
      )
      await expectCode(
        structure.createSemester(tx, actors.superAdmin, {
          sessionId: ids.session,
          number: 2,
          registrationOpensAt: "2031-02-01T00:00:00Z",
          registrationClosesAt: "2031-01-01T00:00:00Z",
        }),
        "VALIDATION"
      )
      await expectCode(
        structure.createSemester(tx, actors.superAdmin, {
          sessionId: ids.session,
          number: 3,
          registrationOpensAt: "2031-01-01T00:00:00Z",
          registrationClosesAt: "2031-02-01T00:00:00Z",
        }),
        "VALIDATION"
      )
    })
  })

  it("rejects a semester number and a window the database also refuses", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ids } = await buildAcademicFixture(tx)
      // Raw writes skip the service validation, so these exercise the CHECK constraints.
      await expect(
        tx.semester.create({
          data: {
            sessionId: ids.session,
            number: 3,
            registrationOpensAt: new Date("2031-01-01T00:00:00Z"),
            registrationClosesAt: new Date("2031-02-01T00:00:00Z"),
          },
        })
      ).rejects.toThrow()
    })
  })
})

describe("department boundaries", () => {
  it("lets a department admin manage programs only in their own department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)

      const program = await structure.createProgram(tx, actors.adminA, {
        departmentId: ids.deptA,
        code: `NP${sfx}`,
        name: "New program",
      })
      expect(program.departmentId).toBe(ids.deptA)

      await expectCode(
        structure.createProgram(tx, actors.adminA, {
          departmentId: ids.deptB,
          code: `XP${sfx}`,
          name: "Other department",
        }),
        "FORBIDDEN"
      )
      await expectCode(
        structure.updateProgram(tx, actors.adminA, { id: ids.programB, name: "Hijacked" }),
        "FORBIDDEN"
      )
      await expectCode(structure.deleteProgram(tx, actors.adminB, { id: ids.programA }), "FORBIDDEN")
      // Moving a program into another department needs access to both.
      await expectCode(
        structure.updateProgram(tx, actors.adminA, { id: program.id, departmentId: ids.deptB }),
        "FORBIDDEN"
      )
    })
  })

  it("gives a department admin without an assignment no access at all", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)
      await expectCode(
        structure.createProgram(tx, actors.adminNone, {
          departmentId: ids.deptA,
          code: `NA${sfx}`,
          name: "Nope",
        }),
        "FORBIDDEN"
      )
    })
  })

  it("lets a super admin act in any department", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)
      await structure.createProgram(tx, actors.superAdmin, {
        departmentId: ids.deptA,
        code: `SA${sfx}`,
        name: "A",
      })
      await structure.createProgram(tx, actors.superAdmin, {
        departmentId: ids.deptB,
        code: `SB${sfx}`,
        name: "B",
      })
    })
  })

  it("keeps the level catalog super-admin only but program levels department-scoped", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)

      await expectCode(
        structure.createLevel(tx, actors.adminA, { code: `${sfx}-300`, name: "300 Level" }),
        "FORBIDDEN"
      )
      const level = await structure.createLevel(tx, actors.superAdmin, {
        code: `${sfx}-300`,
        name: "300 Level",
      })

      await structure.addProgramLevel(tx, actors.adminA, { programId: ids.programA, levelId: level.id })
      // Idempotent.
      await structure.addProgramLevel(tx, actors.adminA, { programId: ids.programA, levelId: level.id })
      await expectCode(
        structure.addProgramLevel(tx, actors.adminA, { programId: ids.programB, levelId: level.id }),
        "FORBIDDEN"
      )
    })
  })

  it("assigns a department admin to a department, super admin only", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        structure.assignDepartmentAdmin(tx, actors.adminA, {
          userId: ids.userAdminNone,
          departmentId: ids.deptA,
        }),
        "FORBIDDEN"
      )
      // Only DEPARTMENT_ADMIN users are scoped to a department.
      await expectCode(
        structure.assignDepartmentAdmin(tx, actors.superAdmin, {
          userId: ids.userStudentA,
          departmentId: ids.deptA,
        }),
        "VALIDATION"
      )
      const row = await structure.assignDepartmentAdmin(tx, actors.superAdmin, {
        userId: ids.userAdminNone,
        departmentId: ids.deptB,
      })
      expect(row).toMatchObject({ departmentId: ids.deptB })
    })
  })
})

describe("role permission management", () => {
  it("lets a super admin grant and revoke a permission", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors } = await buildAcademicFixture(tx)
      const lecturer = { id: "x", role: "LECTURER" as const }
      const code = PERMISSIONS.PROGRAM_MANAGE

      expect(await hasPermission(tx, lecturer, code)).toBe(false)
      await structure.grantRolePermission(tx, actors.superAdmin, { role: "LECTURER", permission: code })
      await structure.grantRolePermission(tx, actors.superAdmin, { role: "LECTURER", permission: code })
      expect(await hasPermission(tx, lecturer, code)).toBe(true)

      await structure.revokeRolePermission(tx, actors.superAdmin, { role: "LECTURER", permission: code })
      expect(await hasPermission(tx, lecturer, code)).toBe(false)
    })
  })

  it("refuses non-super-admins, unknown permissions and lock-out edits", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors } = await buildAcademicFixture(tx)

      await expectCode(
        structure.grantRolePermission(tx, actors.adminA, { role: "STUDENT", permission: "program:manage" }),
        "FORBIDDEN"
      )
      await expectCode(
        structure.grantRolePermission(tx, actors.superAdmin, { role: "STUDENT", permission: "made:up" }),
        "VALIDATION"
      )
      // Reserved for super admins even if someone tries to hand it out.
      await expectCode(
        structure.grantRolePermission(tx, actors.superAdmin, {
          role: "DEPARTMENT_ADMIN",
          permission: "faculty:manage",
        }),
        "VALIDATION"
      )
      await expectCode(
        structure.revokeRolePermission(tx, actors.superAdmin, {
          role: "SUPER_ADMIN",
          permission: "role_permission:manage",
        }),
        "VALIDATION"
      )
    })
  })
})

describe("personal profile", () => {
  it("lets a user read their profile and change permitted fields", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)

      const profile = await profiles.getMyProfile(tx, actors.studentA)
      expect(profile.id).toBe(ids.userStudentA)
      expect(profile.studentProfile?.program.department.faculty.id).toBe(ids.faculty)
      expect(profile.studentProfile?.enrollments).toHaveLength(1)
      expect(profile).not.toHaveProperty("passwordHash")

      const updated = await profiles.updateMyProfile(tx, actors.studentA, {
        firstName: "  Renamed ",
      })
      expect(updated.firstName).toBe("Renamed")
    })
  })

  it("refuses academic identity, role and email changes through self-service", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)

      for (const forbiddenField of [
        { matricNumber: "HACK-1" },
        { programId: ids.programB },
        { levelId: ids.level200 },
        { role: "SUPER_ADMIN" },
        { email: "new@example.com" },
        { firstName: "Ok", departmentId: ids.deptB },
      ]) {
        await expectCode(profiles.updateMyProfile(tx, actors.studentA, forbiddenField), "FORBIDDEN")
      }
      await expectCode(profiles.updateMyProfile(tx, actors.studentA, { nickname: "x" }), "VALIDATION")
      await expectCode(profiles.updateMyProfile(tx, actors.studentA, { firstName: "" }), "VALIDATION")

      const unchanged = await tx.studentProfile.findUniqueOrThrow({ where: { id: ids.studentA } })
      expect(unchanged.programId).toBe(ids.programA)
      expect((await tx.user.findUniqueOrThrow({ where: { id: ids.userStudentA } })).role).toBe("STUDENT")
    })
  })
})

describe("administrative identity changes", () => {
  it("lets a department admin change students of their own department only", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)

      const updated = await profiles.updateStudentProfile(tx, actors.adminA, {
        studentId: ids.studentA,
        matricNumber: ` new-${sfx} `,
      })
      expect(updated.matricNumber).toBe(`NEW-${sfx}`)

      await expectCode(
        profiles.updateStudentProfile(tx, actors.adminA, {
          studentId: ids.studentB,
          matricNumber: `X-${sfx}`,
        }),
        "FORBIDDEN"
      )
      await expectCode(
        profiles.updateStudentProfile(tx, actors.studentA, {
          studentId: ids.studentA,
          matricNumber: `X-${sfx}`,
        }),
        "FORBIDDEN"
      )
    })
  })

  it("needs access to both programs to transfer a student, and keeps history", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)

      await expectCode(
        profiles.updateStudentProfile(tx, actors.adminA, {
          studentId: ids.studentA,
          programId: ids.programB,
        }),
        "FORBIDDEN"
      )

      await profiles.updateStudentProfile(tx, actors.superAdmin, {
        studentId: ids.studentA,
        programId: ids.programB,
      })

      const profile = await tx.studentProfile.findUniqueOrThrow({ where: { id: ids.studentA } })
      expect(profile.programId).toBe(ids.programB)
      // The semester already recorded still shows the program the student was in.
      const enrollment = await tx.studentSemesterEnrollment.findUniqueOrThrow({
        where: { id: ids.enrollmentA },
      })
      expect(enrollment.programId).toBe(ids.programA)
    })
  })

  it("only creates profiles for users with a matching role", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids, sfx } = await buildAcademicFixture(tx)
      await expectCode(
        profiles.createStudentProfile(tx, actors.adminA, {
          userId: ids.userLecturerA2,
          matricNumber: `M-${sfx}`,
          programId: ids.programA,
          entrySessionId: ids.session,
        }),
        "VALIDATION"
      )
      await expectCode(
        profiles.createLecturerProfile(tx, actors.adminA, {
          userId: ids.userStudentA,
          staffNumber: `S-${sfx}`,
          departmentId: ids.deptA,
        }),
        "VALIDATION"
      )
      await expectCode(
        profiles.createLecturerProfile(tx, actors.adminA, {
          userId: ids.userLecturerA2,
          staffNumber: `S-${sfx}`,
          departmentId: ids.deptB,
        }),
        "FORBIDDEN"
      )
    })
  })
})

describe("semester enrollment", () => {
  it("validates the level against the program and the department boundary", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)

      // Level 200 is not offered by program B.
      await expectCode(
        profiles.createEnrollment(tx, actors.superAdmin, {
          studentId: ids.studentNoEnrollment,
          semesterId: ids.semester,
          programId: ids.programB,
          levelId: ids.level200,
        }),
        "VALIDATION"
      )
      await expectCode(
        profiles.createEnrollment(tx, actors.adminB, {
          studentId: ids.studentNoEnrollment,
          semesterId: ids.semester,
          levelId: ids.level100,
        }),
        "FORBIDDEN"
      )

      const enrollment = await profiles.createEnrollment(tx, actors.adminA, {
        studentId: ids.studentNoEnrollment,
        semesterId: ids.semester,
        levelId: ids.level100,
      })
      // The program defaults to the student's current program.
      expect(enrollment.programId).toBe(ids.programA)
    })
  })

  it("rejects a second enrollment for the same semester", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { actors, ids } = await buildAcademicFixture(tx)
      await expectCode(
        profiles.createEnrollment(tx, actors.adminA, {
          studentId: ids.studentA,
          semesterId: ids.semester,
          levelId: ids.level100,
        }),
        "CONFLICT"
      )
    })
  })

  it("makes the database refuse a level the program does not offer", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ids } = await buildAcademicFixture(tx)
      await expect(
        tx.studentSemesterEnrollment.create({
          data: {
            studentId: ids.studentNoEnrollment,
            semesterId: ids.semester,
            programId: ids.programB,
            levelId: ids.level200,
          },
        })
      ).rejects.toThrow()
    })
  })
})
