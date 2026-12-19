import * as z from "zod"

import type { Prisma } from "@/src/generated/prisma/client"
import {
  requireLecturerProfile,
  requirePermission,
  requireStudentProfile,
  resolveAdminScope,
  type Actor,
  type Db,
} from "@/src/server/authz/authorize"
import { PERMISSIONS } from "@/src/server/authz/permissions"
import {
  conflict,
  forbidden,
  found,
  guard,
  notFound,
  parseInput,
  validationError,
} from "@/src/server/errors"

import { id, pagination } from "./schemas"
import { inTransaction, type Database } from "./tx"

const P = PERMISSIONS

type Options = {
  /** Clock override, used by tests to place a request inside or outside the window. */
  now?: Date
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const registrationRow = {
  id: true,
  status: true,
  registeredAt: true,
  withdrawnAt: true,
  offering: {
    select: {
      id: true,
      creditUnits: true,
      course: { select: { id: true, code: true, title: true, departmentId: true } },
    },
  },
} satisfies Prisma.CourseRegistrationSelect

/** The student's registered courses with their total units. Withdrawn rows are not counted. */
async function summarize(db: Db, enrollmentId: string, semesterId: string) {
  const registrations = await db.courseRegistration.findMany({
    where: { enrollmentId, status: "REGISTERED" },
    select: registrationRow,
    orderBy: { offering: { course: { code: "asc" } } },
  })
  const totalCreditUnits = registrations.reduce((sum, r) => sum + r.offering.creditUnits, 0)
  return { enrollmentId, semesterId, registrations, totalCreditUnits }
}

function assertRegistrationOpen(
  semester: { status: string; registrationOpensAt: Date; registrationClosesAt: Date },
  now: Date
) {
  if (semester.status !== "ACTIVE") {
    throw conflict("Registration is closed: the semester is not active.")
  }
  if (now < semester.registrationOpensAt) {
    throw conflict("Registration has not opened yet.")
  }
  if (now > semester.registrationClosesAt) {
    throw conflict("The registration window has closed.")
  }
}

/**
 * Finds the student's enrollment for the semester and takes a row lock on it.
 * Every register and withdraw request for that enrollment queues here, so
 * concurrent requests are applied one at a time and the credit total they
 * read cannot go stale. Must run inside a transaction.
 */
async function lockEnrollment(tx: Db, studentId: string, semesterId: string) {
  const enrollment = found(
    await tx.studentSemesterEnrollment.findUnique({
      where: { studentId_semesterId: { studentId, semesterId } },
      select: { id: true, semesterId: true, programId: true, levelId: true },
    }),
    "Your enrollment for this semester"
  )
  await tx.$queryRaw`SELECT id FROM student_semester_enrollments WHERE id = ${enrollment.id}::uuid FOR UPDATE`
  const semester = found(
    await tx.semester.findUnique({ where: { id: semesterId } }),
    "Semester"
  )
  return { enrollment, semester }
}

// ---------------------------------------------------------------------------
// Student: eligibility, registration, withdrawal
// ---------------------------------------------------------------------------

const semesterOnly = z.object({ semesterId: id })

/**
 * Offerings in the semester that the student's program and level list for this
 * semester number, including courses owned by other departments.
 */
export async function listEligibleOfferings(db: Db, actor: Actor, input: unknown) {
  const { semesterId } = parseInput(semesterOnly, input)
  await requirePermission(db, actor, P.ELIGIBLE_COURSES_VIEW)
  const student = await requireStudentProfile(db, actor)

  const enrollment = found(
    await db.studentSemesterEnrollment.findUnique({
      where: { studentId_semesterId: { studentId: student.id, semesterId } },
      select: { id: true, programId: true, levelId: true, semester: { select: { number: true } } },
    }),
    "Your enrollment for this semester"
  )

  const curriculum = await db.programCourse.findMany({
    where: {
      programId: enrollment.programId,
      levelId: enrollment.levelId,
      semesterNumber: enrollment.semester.number,
    },
    select: { courseId: true, requirementType: true },
  })
  const requirement = new Map(curriculum.map((row) => [row.courseId, row.requirementType]))

  const offerings = await db.courseOffering.findMany({
    where: { semesterId, courseId: { in: [...requirement.keys()] } },
    select: {
      id: true,
      creditUnits: true,
      course: { select: { id: true, code: true, title: true, departmentId: true } },
      registrations: {
        where: { enrollmentId: enrollment.id },
        select: { status: true },
      },
    },
    orderBy: { course: { code: "asc" } },
  })

  return offerings.map(({ registrations, ...offering }) => ({
    ...offering,
    requirementType: requirement.get(offering.course.id)!,
    registrationStatus: registrations[0]?.status ?? null,
  }))
}

const registerInput = z.object({
  semesterId: id,
  offeringIds: z.array(id).min(1, { error: "Select at least one course." }).max(30),
})

/**
 * Registers the signed-in student for one or more offerings.
 *
 * The whole request is validated before anything is written and is saved in a
 * single transaction, so it either applies completely or not at all.
 * Repeating a request is safe: courses already registered are left alone and
 * a withdrawn course is restored on its existing row.
 */
export async function registerCourses(
  client: Database,
  actor: Actor,
  input: unknown,
  options: Options = {}
) {
  const { semesterId, offeringIds } = parseInput(registerInput, input)
  const duplicates = [...new Set(offeringIds.filter((v, i) => offeringIds.indexOf(v) !== i))]
  if (duplicates.length > 0) {
    throw validationError("The same course was selected more than once.", {
      offeringIds: duplicates.map((d) => `Duplicate selection: ${d}`),
    })
  }
  const now = options.now ?? new Date()

  return guard(() =>
    inTransaction(client, async (tx) => {
      await requirePermission(tx, actor, P.REGISTRATION_CREATE)
      const student = await requireStudentProfile(tx, actor)
      const { enrollment, semester } = await lockEnrollment(tx, student.id, semesterId)
      assertRegistrationOpen(semester, now)

      const offerings = await tx.courseOffering.findMany({
        where: { id: { in: offeringIds } },
        select: { id: true, courseId: true, semesterId: true, creditUnits: true },
      })
      if (offerings.length !== offeringIds.length) {
        throw notFound("One or more of the selected course offerings")
      }
      const otherSemester = offerings.filter((o) => o.semesterId !== enrollment.semesterId)
      if (otherSemester.length > 0) {
        throw validationError("Some courses are not offered in this semester.", {
          offeringIds: otherSemester.map((o) => `Not offered in this semester: ${o.id}`),
        })
      }

      // Eligibility comes from the curriculum for the enrollment's program,
      // level and the semester's number, never from the department.
      const curriculum = await tx.programCourse.findMany({
        where: {
          programId: enrollment.programId,
          levelId: enrollment.levelId,
          semesterNumber: semester.number,
          courseId: { in: offerings.map((o) => o.courseId) },
        },
        select: { courseId: true },
      })
      const eligible = new Set(curriculum.map((row) => row.courseId))
      const ineligible = offerings.filter((o) => !eligible.has(o.courseId))
      if (ineligible.length > 0) {
        throw validationError("Some courses are not available to your program and level.", {
          offeringIds: ineligible.map((o) => `Not eligible: ${o.id}`),
        })
      }

      const existing = await tx.courseRegistration.findMany({
        where: { enrollmentId: enrollment.id, offeringId: { in: offeringIds } },
        select: { id: true, offeringId: true, status: true },
      })
      const existingByOffering = new Map(existing.map((row) => [row.offeringId, row]))

      const pending = offerings.filter(
        (o) => existingByOffering.get(o.id)?.status !== "REGISTERED"
      )

      if (semester.maxCreditUnits !== null && pending.length > 0) {
        const current = await summarize(tx, enrollment.id, semesterId)
        const total =
          current.totalCreditUnits + pending.reduce((sum, o) => sum + o.creditUnits, 0)
        if (total > semester.maxCreditUnits) {
          throw conflict(
            `This would bring you to ${total} credit units; the limit for this semester is ${semester.maxCreditUnits}.`
          )
        }
      }

      const restoreIds = pending
        .map((o) => existingByOffering.get(o.id))
        .filter((row) => row !== undefined)
        .map((row) => row.id)
      const createRows = pending.filter((o) => !existingByOffering.has(o.id))

      if (restoreIds.length > 0) {
        await tx.courseRegistration.updateMany({
          where: { id: { in: restoreIds } },
          data: { status: "REGISTERED", withdrawnAt: null, registeredAt: now },
        })
      }
      if (createRows.length > 0) {
        await tx.courseRegistration.createMany({
          data: createRows.map((o) => ({
            enrollmentId: enrollment.id,
            offeringId: o.id,
            semesterId: enrollment.semesterId,
            registeredAt: now,
          })),
        })
      }

      return {
        ...(await summarize(tx, enrollment.id, semesterId)),
        changes: {
          registered: createRows.length,
          restored: restoreIds.length,
          unchanged: offerings.length - pending.length,
        },
      }
    })
  )
}

/**
 * Withdraws the signed-in student from an offering while registration is open.
 * The row is kept (status WITHDRAWN) so the course can be re-registered later.
 * Withdrawing a course that is already withdrawn succeeds without changes.
 */
export async function withdrawCourse(
  client: Database,
  actor: Actor,
  input: unknown,
  options: Options = {}
) {
  const { offeringId } = parseInput(z.object({ offeringId: id }), input)
  const now = options.now ?? new Date()

  return guard(() =>
    inTransaction(client, async (tx) => {
      await requirePermission(tx, actor, P.REGISTRATION_WITHDRAW)
      const student = await requireStudentProfile(tx, actor)
      const offering = found(
        await tx.courseOffering.findUnique({
          where: { id: offeringId },
          select: { semesterId: true },
        }),
        "Course offering"
      )
      // Ownership comes from the student's own enrollment: another student's
      // registration can never be matched here.
      const { enrollment, semester } = await lockEnrollment(tx, student.id, offering.semesterId)
      assertRegistrationOpen(semester, now)

      const registration = found(
        await tx.courseRegistration.findUnique({
          where: { enrollmentId_offeringId: { enrollmentId: enrollment.id, offeringId } },
          select: { id: true, status: true },
        }),
        "Your registration for this course"
      )
      if (registration.status === "REGISTERED") {
        await tx.courseRegistration.update({
          where: { id: registration.id },
          data: { status: "WITHDRAWN", withdrawnAt: now },
        })
      }
      return summarize(tx, enrollment.id, semester.id)
    })
  )
}

/** The signed-in student's registered courses and total registered credit units. */
export async function getMyRegistrations(db: Db, actor: Actor, input: unknown) {
  const { semesterId } = parseInput(semesterOnly, input)
  await requirePermission(db, actor, P.REGISTRATION_VIEW_OWN)
  const student = await requireStudentProfile(db, actor)
  const enrollment = found(
    await db.studentSemesterEnrollment.findUnique({
      where: { studentId_semesterId: { studentId: student.id, semesterId } },
      select: { id: true },
    }),
    "Your enrollment for this semester"
  )
  return summarize(db, enrollment.id, semesterId)
}

// ---------------------------------------------------------------------------
// Lecturers and administrators: class lists and registrations
// ---------------------------------------------------------------------------

const studentRow = {
  id: true,
  status: true,
  registeredAt: true,
  enrollment: {
    select: {
      student: {
        select: {
          id: true,
          matricNumber: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
      programLevel: {
        select: {
          program: { select: { code: true, name: true, departmentId: true } },
          level: { select: { code: true } },
        },
      },
    },
  },
} satisfies Prisma.CourseRegistrationSelect

/**
 * Students registered for one offering. Allowed for a lecturer assigned to the
 * offering, a department admin whose department owns the course, or a super admin.
 */
export async function getClassList(db: Db, actor: Actor, input: unknown) {
  const { offeringId } = parseInput(z.object({ offeringId: id }), input)
  const offering = found(
    await db.courseOffering.findUnique({
      where: { id: offeringId },
      select: {
        id: true,
        semesterId: true,
        creditUnits: true,
        course: { select: { id: true, code: true, title: true, departmentId: true } },
      },
    }),
    "Course offering"
  )

  await authorizeClassList(db, actor, offering.id, offering.course.departmentId)

  const students = await db.courseRegistration.findMany({
    where: { offeringId, status: "REGISTERED" },
    select: studentRow,
    orderBy: { enrollment: { student: { matricNumber: "asc" } } },
  })
  return { offering, students }
}

async function authorizeClassList(
  db: Db,
  actor: Actor,
  offeringId: string,
  ownerDepartmentId: string
) {
  if (actor.role === "LECTURER") {
    await requirePermission(db, actor, P.CLASSLIST_VIEW_ASSIGNED)
    const lecturer = await requireLecturerProfile(db, actor)
    const assigned = await db.courseLecturer.findUnique({
      where: { offeringId_lecturerId: { offeringId, lecturerId: lecturer.id } },
      select: { offeringId: true },
    })
    if (!assigned) throw forbidden("You are not assigned to this course offering.")
    return
  }
  if (actor.role === "SUPER_ADMIN") {
    await requirePermission(db, actor, P.REGISTRATION_VIEW_UNIVERSITY)
    return
  }
  if (actor.role === "DEPARTMENT_ADMIN") {
    await requirePermission(db, actor, P.REGISTRATION_VIEW_DEPARTMENT)
    const scope = await resolveAdminScope(db, actor)
    if (scope.kind !== "department" || scope.departmentId !== ownerDepartmentId) {
      throw forbidden("This offering belongs to another department.")
    }
    return
  }
  throw forbidden("You cannot view class lists.")
}

const listInput = z.object({
  semesterId: id.optional(),
  offeringId: id.optional(),
  departmentId: id.optional(),
  status: z.enum(["REGISTERED", "WITHDRAWN"]).optional(),
  ...pagination.shape,
})

/**
 * Registrations visible to an administrator. A department admin sees students
 * enrolled in programs of their department; a super admin sees everything and
 * may narrow by department. Students and lecturers have no access here.
 */
export async function listRegistrations(db: Db, actor: Actor, input: unknown) {
  const filters = parseInput(listInput, input ?? {})

  let departmentId: string | undefined
  if (actor.role === "SUPER_ADMIN") {
    await requirePermission(db, actor, P.REGISTRATION_VIEW_UNIVERSITY)
    departmentId = filters.departmentId
  } else if (actor.role === "DEPARTMENT_ADMIN") {
    await requirePermission(db, actor, P.REGISTRATION_VIEW_DEPARTMENT)
    const scope = await resolveAdminScope(db, actor)
    if (scope.kind !== "department") throw forbidden()
    if (filters.departmentId && filters.departmentId !== scope.departmentId) {
      throw forbidden("This department is outside your scope.")
    }
    departmentId = scope.departmentId
  } else {
    throw forbidden("You cannot view registrations.")
  }

  const where: Prisma.CourseRegistrationWhereInput = {
    ...(filters.semesterId ? { semesterId: filters.semesterId } : {}),
    ...(filters.offeringId ? { offeringId: filters.offeringId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(departmentId
      ? { enrollment: { programLevel: { program: { departmentId } } } }
      : {}),
  }

  // Sequential on purpose: inside a transaction both queries share one connection.
  const items = await db.courseRegistration.findMany({
    where,
    select: { ...studentRow, offering: registrationRow.offering },
    orderBy: [{ registeredAt: "desc" }, { id: "asc" }],
    skip: filters.skip,
    take: filters.take,
  })
  const total = await db.courseRegistration.count({ where })
  return { items, total, skip: filters.skip, take: filters.take }
}
