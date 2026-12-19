import * as z from "zod"

import {
  requireDepartmentAccess,
  requirePermission,
  type Actor,
  type Db,
} from "@/src/server/authz/authorize"
import { PERMISSIONS } from "@/src/server/authz/permissions"
import { forbidden, found, guard, parseInput, validationError } from "@/src/server/errors"

import { id } from "./schemas"

const P = PERMISSIONS

/**
 * Fields a user may change about themselves. Email, role, active status and
 * every academic identity field are deliberately absent.
 */
const personalFields = {
  firstName: z.string().trim().min(1, { error: "Enter your first name." }).max(100),
  lastName: z.string().trim().min(1, { error: "Enter your last name." }).max(100),
}

/** Submitting any of these through the self-service endpoint is refused outright. */
const ADMINISTRATIVE_FIELDS = [
  "email",
  "role",
  "isActive",
  "matricNumber",
  "staffNumber",
  "programId",
  "levelId",
  "departmentId",
  "entrySessionId",
]

const matricNumber = z.string().trim().toUpperCase().min(1, { error: "Enter a matric number." }).max(32)
const staffNumber = z.string().trim().toUpperCase().min(1, { error: "Enter a staff number." }).max(32)

// ---------------------------------------------------------------------------
// Self-service
// ---------------------------------------------------------------------------

export async function getMyProfile(db: Db, actor: Actor) {
  await requirePermission(db, actor, P.PROFILE_VIEW_OWN)
  return found(
    await db.user.findUnique({
      where: { id: actor.id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        studentProfile: {
          select: {
            id: true,
            matricNumber: true,
            entrySession: { select: { id: true, name: true } },
            program: {
              select: {
                id: true,
                code: true,
                name: true,
                department: {
                  select: {
                    id: true,
                    code: true,
                    name: true,
                    faculty: { select: { id: true, code: true, name: true } },
                  },
                },
              },
            },
            // Own history: one row per semester, newest first.
            enrollments: {
              select: {
                id: true,
                semester: { select: { id: true, number: true, session: { select: { name: true } } } },
                programLevel: {
                  select: {
                    program: { select: { code: true, name: true } },
                    level: { select: { code: true, name: true } },
                  },
                },
              },
              orderBy: { createdAt: "desc" },
            },
          },
        },
        lecturerProfile: {
          select: {
            id: true,
            staffNumber: true,
            department: {
              select: {
                id: true,
                code: true,
                name: true,
                faculty: { select: { id: true, code: true, name: true } },
              },
            },
          },
        },
        departmentAssignment: {
          select: { department: { select: { id: true, code: true, name: true } } },
        },
      },
    }),
    "Your profile"
  )
}

export async function updateMyProfile(db: Db, actor: Actor, input: unknown) {
  if (typeof input === "object" && input !== null) {
    const blocked = ADMINISTRATIVE_FIELDS.filter((key) => key in input)
    if (blocked.length > 0) {
      throw forbidden(
        `${blocked.join(", ")} can only be changed through an administrative update.`
      )
    }
  }
  const data = parseInput(z.strictObject({ ...personalFields }).partial(), input)
  await requirePermission(db, actor, P.PROFILE_UPDATE_OWN)
  // The row is derived from the authenticated user, never from the input.
  return guard(() =>
    db.user.update({
      where: { id: actor.id },
      data,
      select: { id: true, email: true, firstName: true, lastName: true, role: true },
    })
  )
}

// ---------------------------------------------------------------------------
// Administrative: academic identity
// ---------------------------------------------------------------------------

/** Department of the program a student currently belongs to. */
async function studentDepartment(db: Db, studentId: string) {
  const student = found(
    await db.studentProfile.findUnique({
      where: { id: studentId },
      select: { id: true, programId: true, program: { select: { departmentId: true } } },
    }),
    "Student"
  )
  return { student, departmentId: student.program.departmentId }
}

async function programDepartment(db: Db, programId: string) {
  const program = found(
    await db.program.findUnique({ where: { id: programId }, select: { departmentId: true } }),
    "Program"
  )
  return program.departmentId
}

export async function createStudentProfile(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(
    z.object({ userId: id, matricNumber, programId: id, entrySessionId: id }),
    input
  )
  await requireDepartmentAccess(
    db,
    actor,
    P.STUDENT_PROFILE_MANAGE,
    await programDepartment(db, data.programId)
  )
  const user = found(
    await db.user.findUnique({ where: { id: data.userId }, select: { role: true } }),
    "User"
  )
  if (user.role !== "STUDENT") {
    throw validationError("Only users with the STUDENT role can have a student profile.")
  }
  found(await db.academicSession.findUnique({ where: { id: data.entrySessionId }, select: { id: true } }), "Academic session")
  return guard(() => db.studentProfile.create({ data }))
}

/**
 * Changes a student's matric number, program or entry session. Moving a
 * student between programs needs access to both departments. Past enrollments
 * keep the program and level they were recorded with.
 */
export async function updateStudentProfile(db: Db, actor: Actor, input: unknown) {
  const { studentId, ...data } = parseInput(
    z.object({
      studentId: id,
      matricNumber: matricNumber.optional(),
      programId: id.optional(),
      entrySessionId: id.optional(),
    }),
    input
  )
  const { departmentId } = await studentDepartment(db, studentId)
  await requireDepartmentAccess(db, actor, P.STUDENT_PROFILE_MANAGE, departmentId)
  if (data.programId) {
    await requireDepartmentAccess(
      db,
      actor,
      P.STUDENT_PROFILE_MANAGE,
      await programDepartment(db, data.programId)
    )
  }
  if (data.entrySessionId) {
    found(await db.academicSession.findUnique({ where: { id: data.entrySessionId }, select: { id: true } }), "Academic session")
  }
  return guard(() => db.studentProfile.update({ where: { id: studentId }, data }))
}

export async function createLecturerProfile(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(z.object({ userId: id, staffNumber, departmentId: id }), input)
  await requireDepartmentAccess(db, actor, P.LECTURER_PROFILE_MANAGE, data.departmentId)
  found(await db.department.findUnique({ where: { id: data.departmentId }, select: { id: true } }), "Department")
  const user = found(
    await db.user.findUnique({ where: { id: data.userId }, select: { role: true } }),
    "User"
  )
  if (user.role !== "LECTURER") {
    throw validationError("Only users with the LECTURER role can have a lecturer profile.")
  }
  return guard(() => db.lecturerProfile.create({ data }))
}

export async function updateLecturerProfile(db: Db, actor: Actor, input: unknown) {
  const { lecturerId, ...data } = parseInput(
    z.object({ lecturerId: id, staffNumber: staffNumber.optional(), departmentId: id.optional() }),
    input
  )
  const lecturer = found(
    await db.lecturerProfile.findUnique({ where: { id: lecturerId }, select: { departmentId: true } }),
    "Lecturer"
  )
  await requireDepartmentAccess(db, actor, P.LECTURER_PROFILE_MANAGE, lecturer.departmentId)
  if (data.departmentId && data.departmentId !== lecturer.departmentId) {
    await requireDepartmentAccess(db, actor, P.LECTURER_PROFILE_MANAGE, data.departmentId)
    found(await db.department.findUnique({ where: { id: data.departmentId }, select: { id: true } }), "Department")
  }
  return guard(() => db.lecturerProfile.update({ where: { id: lecturerId }, data }))
}

/**
 * Places a student in a program and level for one semester. The program
 * defaults to the student's current program; the level must belong to it.
 * Each call adds a new row, so earlier semesters are never rewritten.
 */
export async function createEnrollment(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(
    z.object({ studentId: id, semesterId: id, levelId: id, programId: id.optional() }),
    input
  )
  const { student, departmentId } = await studentDepartment(db, data.studentId)
  await requireDepartmentAccess(db, actor, P.ENROLLMENT_MANAGE, departmentId)

  const programId = data.programId ?? student.programId
  if (programId !== student.programId) {
    await requireDepartmentAccess(
      db,
      actor,
      P.ENROLLMENT_MANAGE,
      await programDepartment(db, programId)
    )
  }
  found(await db.semester.findUnique({ where: { id: data.semesterId }, select: { id: true } }), "Semester")

  const offered = await db.programLevel.findUnique({
    where: { programId_levelId: { programId, levelId: data.levelId } },
    select: { programId: true },
  })
  if (!offered) {
    throw validationError("That level is not offered by the program.", {
      levelId: ["The level does not belong to this program."],
    })
  }

  return guard(() =>
    db.studentSemesterEnrollment.create({
      data: {
        studentId: data.studentId,
        semesterId: data.semesterId,
        programId,
        levelId: data.levelId,
      },
    })
  )
}
