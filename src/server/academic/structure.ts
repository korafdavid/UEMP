import * as z from "zod"

import {
  requireDepartmentAccess,
  requireUniversityAccess,
  type Actor,
  type Db,
} from "@/src/server/authz/authorize"
import {
  ALL_PERMISSION_CODES,
  PERMISSIONS,
  UNIVERSITY_ONLY_PERMISSIONS,
  type PermissionCode,
} from "@/src/server/authz/permissions"
import { found, guard, parseInput, validationError } from "@/src/server/errors"

import { calendarDate, code, id, name, semesterNumber, timestamp } from "./schemas"

const P = PERMISSIONS

// ---------------------------------------------------------------------------
// Faculties (super admin only)
// ---------------------------------------------------------------------------

const facultyCreate = z.object({ code, name })
const facultyUpdate = z.object({ id, code: code.optional(), name: name.optional() })

export async function createFaculty(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(facultyCreate, input)
  await requireUniversityAccess(db, actor, P.FACULTY_MANAGE)
  return guard(() => db.faculty.create({ data }))
}

export async function updateFaculty(db: Db, actor: Actor, input: unknown) {
  const { id: facultyId, ...data } = parseInput(facultyUpdate, input)
  await requireUniversityAccess(db, actor, P.FACULTY_MANAGE)
  return guard(() => db.faculty.update({ where: { id: facultyId }, data }))
}

export async function deleteFaculty(db: Db, actor: Actor, input: unknown) {
  const { id: facultyId } = parseInput(z.object({ id }), input)
  await requireUniversityAccess(db, actor, P.FACULTY_MANAGE)
  return guard(() => db.faculty.delete({ where: { id: facultyId } }))
}

// ---------------------------------------------------------------------------
// Departments (super admin only)
// ---------------------------------------------------------------------------

const departmentCreate = z.object({ facultyId: id, code, name })
const departmentUpdate = z.object({
  id,
  facultyId: id.optional(),
  code: code.optional(),
  name: name.optional(),
})

export async function createDepartment(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(departmentCreate, input)
  await requireUniversityAccess(db, actor, P.DEPARTMENT_MANAGE)
  found(await db.faculty.findUnique({ where: { id: data.facultyId }, select: { id: true } }), "Faculty")
  return guard(() => db.department.create({ data }))
}

export async function updateDepartment(db: Db, actor: Actor, input: unknown) {
  const { id: departmentId, ...data } = parseInput(departmentUpdate, input)
  await requireUniversityAccess(db, actor, P.DEPARTMENT_MANAGE)
  if (data.facultyId) {
    found(await db.faculty.findUnique({ where: { id: data.facultyId }, select: { id: true } }), "Faculty")
  }
  return guard(() => db.department.update({ where: { id: departmentId }, data }))
}

export async function deleteDepartment(db: Db, actor: Actor, input: unknown) {
  const { id: departmentId } = parseInput(z.object({ id }), input)
  await requireUniversityAccess(db, actor, P.DEPARTMENT_MANAGE)
  return guard(() => db.department.delete({ where: { id: departmentId } }))
}

/** Points a DEPARTMENT_ADMIN at their department, or clears it with `departmentId: null`. */
export async function assignDepartmentAdmin(db: Db, actor: Actor, input: unknown) {
  const { userId, departmentId } = parseInput(
    z.object({ userId: id, departmentId: id.nullable() }),
    input
  )
  await requireUniversityAccess(db, actor, P.DEPARTMENT_MANAGE)
  const user = found(
    await db.user.findUnique({ where: { id: userId }, select: { role: true } }),
    "User"
  )
  if (user.role !== "DEPARTMENT_ADMIN") {
    throw validationError("Only users with the DEPARTMENT_ADMIN role can be assigned a department.")
  }

  if (departmentId === null) {
    await db.departmentAdminAssignment.deleteMany({ where: { userId } })
    return { userId, departmentId: null }
  }
  found(await db.department.findUnique({ where: { id: departmentId }, select: { id: true } }), "Department")
  return guard(() =>
    db.departmentAdminAssignment.upsert({
      where: { userId },
      create: { userId, departmentId },
      update: { departmentId },
    })
  )
}

// ---------------------------------------------------------------------------
// Programs (department-scoped)
// ---------------------------------------------------------------------------

const programCreate = z.object({ departmentId: id, code, name })
const programUpdate = z.object({
  id,
  departmentId: id.optional(),
  code: code.optional(),
  name: name.optional(),
})

export async function createProgram(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(programCreate, input)
  await requireDepartmentAccess(db, actor, P.PROGRAM_MANAGE, data.departmentId)
  found(await db.department.findUnique({ where: { id: data.departmentId }, select: { id: true } }), "Department")
  return guard(() => db.program.create({ data }))
}

export async function updateProgram(db: Db, actor: Actor, input: unknown) {
  const { id: programId, ...data } = parseInput(programUpdate, input)
  const program = found(
    await db.program.findUnique({ where: { id: programId }, select: { departmentId: true } }),
    "Program"
  )
  await requireDepartmentAccess(db, actor, P.PROGRAM_MANAGE, program.departmentId)
  if (data.departmentId && data.departmentId !== program.departmentId) {
    // Moving a program out of a department needs access to the destination too.
    await requireDepartmentAccess(db, actor, P.PROGRAM_MANAGE, data.departmentId)
    found(await db.department.findUnique({ where: { id: data.departmentId }, select: { id: true } }), "Department")
  }
  return guard(() => db.program.update({ where: { id: programId }, data }))
}

export async function deleteProgram(db: Db, actor: Actor, input: unknown) {
  const { id: programId } = parseInput(z.object({ id }), input)
  const program = found(
    await db.program.findUnique({ where: { id: programId }, select: { departmentId: true } }),
    "Program"
  )
  await requireDepartmentAccess(db, actor, P.PROGRAM_MANAGE, program.departmentId)
  return guard(() => db.program.delete({ where: { id: programId } }))
}

// ---------------------------------------------------------------------------
// Academic levels. The level catalog is university-wide, so only a super admin
// edits it; which levels a program offers is department-scoped.
// ---------------------------------------------------------------------------

export async function createLevel(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(z.object({ code, name }), input)
  await requireUniversityAccess(db, actor, P.LEVEL_MANAGE)
  return guard(() => db.academicLevel.create({ data }))
}

export async function updateLevel(db: Db, actor: Actor, input: unknown) {
  const { id: levelId, ...data } = parseInput(
    z.object({ id, code: code.optional(), name: name.optional() }),
    input
  )
  await requireUniversityAccess(db, actor, P.LEVEL_MANAGE)
  return guard(() => db.academicLevel.update({ where: { id: levelId }, data }))
}

export async function deleteLevel(db: Db, actor: Actor, input: unknown) {
  const { id: levelId } = parseInput(z.object({ id }), input)
  await requireUniversityAccess(db, actor, P.LEVEL_MANAGE)
  return guard(() => db.academicLevel.delete({ where: { id: levelId } }))
}

const programLevelInput = z.object({ programId: id, levelId: id })

/** Makes a level available to a program. Repeating the call is harmless. */
export async function addProgramLevel(db: Db, actor: Actor, input: unknown) {
  const { programId, levelId } = parseInput(programLevelInput, input)
  const program = found(
    await db.program.findUnique({ where: { id: programId }, select: { departmentId: true } }),
    "Program"
  )
  await requireDepartmentAccess(db, actor, P.LEVEL_MANAGE, program.departmentId)
  found(await db.academicLevel.findUnique({ where: { id: levelId }, select: { id: true } }), "Level")
  return guard(() =>
    db.programLevel.upsert({
      where: { programId_levelId: { programId, levelId } },
      create: { programId, levelId },
      update: {},
    })
  )
}

/** Fails with CONFLICT while enrollments or curricula still use the level. */
export async function removeProgramLevel(db: Db, actor: Actor, input: unknown) {
  const { programId, levelId } = parseInput(programLevelInput, input)
  const program = found(
    await db.program.findUnique({ where: { id: programId }, select: { departmentId: true } }),
    "Program"
  )
  await requireDepartmentAccess(db, actor, P.LEVEL_MANAGE, program.departmentId)
  return guard(() => db.programLevel.delete({ where: { programId_levelId: { programId, levelId } } }))
}

// ---------------------------------------------------------------------------
// Academic sessions and semesters (super admin only)
// ---------------------------------------------------------------------------

const sessionFields = {
  name: z.string().trim().min(1, { error: "Enter a session name." }).max(32),
  startsOn: calendarDate,
  endsOn: calendarDate,
}

export async function createSession(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(z.object(sessionFields), input)
  await requireUniversityAccess(db, actor, P.SESSION_MANAGE)
  assertSessionDates(data.startsOn, data.endsOn)
  return guard(() => db.academicSession.create({ data }))
}

export async function updateSession(db: Db, actor: Actor, input: unknown) {
  const { id: sessionId, ...data } = parseInput(
    z.object({
      id,
      name: sessionFields.name.optional(),
      startsOn: sessionFields.startsOn.optional(),
      endsOn: sessionFields.endsOn.optional(),
    }),
    input
  )
  await requireUniversityAccess(db, actor, P.SESSION_MANAGE)
  const current = found(
    await db.academicSession.findUnique({ where: { id: sessionId } }),
    "Academic session"
  )
  assertSessionDates(data.startsOn ?? current.startsOn, data.endsOn ?? current.endsOn)
  return guard(() => db.academicSession.update({ where: { id: sessionId }, data }))
}

export async function deleteSession(db: Db, actor: Actor, input: unknown) {
  const { id: sessionId } = parseInput(z.object({ id }), input)
  await requireUniversityAccess(db, actor, P.SESSION_MANAGE)
  return guard(() => db.academicSession.delete({ where: { id: sessionId } }))
}

function assertSessionDates(startsOn: Date, endsOn: Date) {
  if (endsOn <= startsOn) {
    throw validationError("The session must end after it starts.", {
      endsOn: ["End date must be after the start date."],
    })
  }
}

const semesterFields = {
  number: semesterNumber,
  registrationOpensAt: timestamp,
  registrationClosesAt: timestamp,
  status: z.enum(["PLANNED", "ACTIVE", "CLOSED"]),
  // Optional cap on registered credit units. null removes the cap.
  maxCreditUnits: z.number().int().positive().nullable(),
}

export async function createSemester(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(
    z.object({
      sessionId: id,
      number: semesterFields.number,
      registrationOpensAt: semesterFields.registrationOpensAt,
      registrationClosesAt: semesterFields.registrationClosesAt,
      status: semesterFields.status.default("PLANNED"),
      maxCreditUnits: semesterFields.maxCreditUnits.default(null),
    }),
    input
  )
  await requireUniversityAccess(db, actor, P.SEMESTER_MANAGE)
  assertRegistrationWindow(data.registrationOpensAt, data.registrationClosesAt)
  found(await db.academicSession.findUnique({ where: { id: data.sessionId }, select: { id: true } }), "Academic session")
  return guard(() => db.semester.create({ data }))
}

export async function updateSemester(db: Db, actor: Actor, input: unknown) {
  const { id: semesterId, ...data } = parseInput(
    z.object({
      id,
      registrationOpensAt: semesterFields.registrationOpensAt.optional(),
      registrationClosesAt: semesterFields.registrationClosesAt.optional(),
      status: semesterFields.status.optional(),
      maxCreditUnits: semesterFields.maxCreditUnits.optional(),
    }),
    input
  )
  await requireUniversityAccess(db, actor, P.SEMESTER_MANAGE)
  const current = found(await db.semester.findUnique({ where: { id: semesterId } }), "Semester")
  assertRegistrationWindow(
    data.registrationOpensAt ?? current.registrationOpensAt,
    data.registrationClosesAt ?? current.registrationClosesAt
  )
  return guard(() => db.semester.update({ where: { id: semesterId }, data }))
}

export async function deleteSemester(db: Db, actor: Actor, input: unknown) {
  const { id: semesterId } = parseInput(z.object({ id }), input)
  await requireUniversityAccess(db, actor, P.SEMESTER_MANAGE)
  return guard(() => db.semester.delete({ where: { id: semesterId } }))
}

function assertRegistrationWindow(opensAt: Date, closesAt: Date) {
  if (closesAt <= opensAt) {
    throw validationError("Registration must close after it opens.", {
      registrationClosesAt: ["Closing time must be after the opening time."],
    })
  }
}

// ---------------------------------------------------------------------------
// Role-permission assignments (super admin only)
// ---------------------------------------------------------------------------

const rolePermissionInput = z.object({
  role: z.enum(["STUDENT", "LECTURER", "DEPARTMENT_ADMIN", "SUPER_ADMIN"]),
  permission: z.enum(ALL_PERMISSION_CODES as [PermissionCode, ...PermissionCode[]]),
})

export async function listRolePermissions(db: Db, actor: Actor) {
  await requireUniversityAccess(db, actor, P.ROLE_PERMISSION_MANAGE)
  const rows = await db.rolePermission.findMany({
    select: { role: true, permission: { select: { code: true, description: true } } },
    orderBy: [{ role: "asc" }, { permission: { code: "asc" } }],
  })
  return rows.map((row) => ({ role: row.role, ...row.permission }))
}

export async function grantRolePermission(db: Db, actor: Actor, input: unknown) {
  const { role, permission } = parseInput(rolePermissionInput, input)
  await requireUniversityAccess(db, actor, P.ROLE_PERMISSION_MANAGE)
  if (UNIVERSITY_ONLY_PERMISSIONS.has(permission) && role !== "SUPER_ADMIN") {
    throw validationError(`"${permission}" can only be held by SUPER_ADMIN.`, {
      permission: ["This permission is reserved for super admins."],
    })
  }
  const row = found(
    await db.permission.findUnique({ where: { code: permission }, select: { id: true } }),
    `Permission "${permission}" (has the seed been run?)`
  )
  return guard(() =>
    db.rolePermission.upsert({
      where: { role_permissionId: { role, permissionId: row.id } },
      create: { role, permissionId: row.id },
      update: {},
    })
  )
}

export async function revokeRolePermission(db: Db, actor: Actor, input: unknown) {
  const { role, permission } = parseInput(rolePermissionInput, input)
  await requireUniversityAccess(db, actor, P.ROLE_PERMISSION_MANAGE)
  if (role === "SUPER_ADMIN" && permission === P.ROLE_PERMISSION_MANAGE) {
    // Revoking this would lock everyone out of permission management.
    throw validationError("Super admins cannot lose the permission to manage permissions.")
  }
  const row = found(
    await db.permission.findUnique({ where: { code: permission }, select: { id: true } }),
    `Permission "${permission}"`
  )
  const { count } = await db.rolePermission.deleteMany({
    where: { role, permissionId: row.id },
  })
  return { role, permission, revoked: count > 0 }
}
