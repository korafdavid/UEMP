import * as z from "zod"

import {
  requireDepartmentAccess,
  requireLecturerProfile,
  requirePermission,
  resolveAdminScope,
  type Actor,
  type Db,
} from "@/src/server/authz/authorize"
import { PERMISSIONS } from "@/src/server/authz/permissions"
import { forbidden, found, guard, parseInput, validationError } from "@/src/server/errors"

import { code, creditUnits, id, semesterNumber } from "./schemas"

const P = PERMISSIONS

const title = z.string().trim().min(1, { error: "Enter a title." }).max(200)

// ---------------------------------------------------------------------------
// Courses: the departmental catalog
// ---------------------------------------------------------------------------

export async function createCourse(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(z.object({ departmentId: id, code, title, creditUnits }), input)
  await requireDepartmentAccess(db, actor, P.COURSE_MANAGE, data.departmentId)
  found(await db.department.findUnique({ where: { id: data.departmentId }, select: { id: true } }), "Department")
  return guard(() => db.course.create({ data }))
}

/**
 * Editing catalog units does not touch existing offerings: they keep the units
 * recorded when they were created.
 */
export async function updateCourse(db: Db, actor: Actor, input: unknown) {
  const { id: courseId, ...data } = parseInput(
    z.object({
      id,
      departmentId: id.optional(),
      code: code.optional(),
      title: title.optional(),
      creditUnits: creditUnits.optional(),
    }),
    input
  )
  const course = found(
    await db.course.findUnique({ where: { id: courseId }, select: { departmentId: true } }),
    "Course"
  )
  await requireDepartmentAccess(db, actor, P.COURSE_MANAGE, course.departmentId)
  if (data.departmentId && data.departmentId !== course.departmentId) {
    await requireDepartmentAccess(db, actor, P.COURSE_MANAGE, data.departmentId)
    found(await db.department.findUnique({ where: { id: data.departmentId }, select: { id: true } }), "Department")
  }
  return guard(() => db.course.update({ where: { id: courseId }, data }))
}

export async function deleteCourse(db: Db, actor: Actor, input: unknown) {
  const { id: courseId } = parseInput(z.object({ id }), input)
  const course = found(
    await db.course.findUnique({ where: { id: courseId }, select: { departmentId: true } }),
    "Course"
  )
  await requireDepartmentAccess(db, actor, P.COURSE_MANAGE, course.departmentId)
  return guard(() => db.course.delete({ where: { id: courseId } }))
}

// ---------------------------------------------------------------------------
// Program curricula. The program's department manages its curriculum, but the
// courses it lists may be owned by any department.
// ---------------------------------------------------------------------------

const requirementType = z.enum(["COMPULSORY", "ELECTIVE"])

export async function addProgramCourse(db: Db, actor: Actor, input: unknown) {
  const data = parseInput(
    z.object({
      programId: id,
      courseId: id,
      levelId: id,
      semesterNumber,
      requirementType,
    }),
    input
  )
  const program = found(
    await db.program.findUnique({ where: { id: data.programId }, select: { departmentId: true } }),
    "Program"
  )
  await requireDepartmentAccess(db, actor, P.CURRICULUM_MANAGE, program.departmentId)
  found(await db.course.findUnique({ where: { id: data.courseId }, select: { id: true } }), "Course")

  const offered = await db.programLevel.findUnique({
    where: { programId_levelId: { programId: data.programId, levelId: data.levelId } },
    select: { programId: true },
  })
  if (!offered) {
    throw validationError("That level is not offered by the program.", {
      levelId: ["The level does not belong to this program."],
    })
  }
  return guard(() => db.programCourse.create({ data }))
}

export async function updateProgramCourse(db: Db, actor: Actor, input: unknown) {
  const { id: programCourseId, requirementType: type } = parseInput(
    z.object({ id, requirementType }),
    input
  )
  const row = found(
    await db.programCourse.findUnique({
      where: { id: programCourseId },
      select: { programLevel: { select: { program: { select: { departmentId: true } } } } },
    }),
    "Curriculum entry"
  )
  await requireDepartmentAccess(
    db,
    actor,
    P.CURRICULUM_MANAGE,
    row.programLevel.program.departmentId
  )
  return guard(() =>
    db.programCourse.update({ where: { id: programCourseId }, data: { requirementType: type } })
  )
}

export async function removeProgramCourse(db: Db, actor: Actor, input: unknown) {
  const { id: programCourseId } = parseInput(z.object({ id }), input)
  const row = found(
    await db.programCourse.findUnique({
      where: { id: programCourseId },
      select: { programLevel: { select: { program: { select: { departmentId: true } } } } },
    }),
    "Curriculum entry"
  )
  await requireDepartmentAccess(
    db,
    actor,
    P.CURRICULUM_MANAGE,
    row.programLevel.program.departmentId
  )
  return guard(() => db.programCourse.delete({ where: { id: programCourseId } }))
}

// ---------------------------------------------------------------------------
// Semester course offerings
// ---------------------------------------------------------------------------

/** Creates an offering, recording the course's current credit units on it. */
export async function createOffering(db: Db, actor: Actor, input: unknown) {
  const { courseId, semesterId } = parseInput(z.object({ courseId: id, semesterId: id }), input)
  const course = found(
    await db.course.findUnique({
      where: { id: courseId },
      select: { departmentId: true, creditUnits: true },
    }),
    "Course"
  )
  // Offerings belong to the department that owns the course.
  await requireDepartmentAccess(db, actor, P.OFFERING_MANAGE, course.departmentId)
  found(await db.semester.findUnique({ where: { id: semesterId }, select: { id: true } }), "Semester")
  return guard(() =>
    db.courseOffering.create({
      data: { courseId, semesterId, creditUnits: course.creditUnits },
    })
  )
}

/**
 * Fails with CONFLICT while lecturers are allocated or students have registered,
 * so neither allocations nor registration history are lost by accident.
 */
export async function deleteOffering(db: Db, actor: Actor, input: unknown) {
  const { id: offeringId } = parseInput(z.object({ id }), input)
  const offering = found(
    await db.courseOffering.findUnique({
      where: { id: offeringId },
      select: { course: { select: { departmentId: true } } },
    }),
    "Course offering"
  )
  await requireDepartmentAccess(db, actor, P.OFFERING_MANAGE, offering.course.departmentId)
  return guard(() => db.courseOffering.delete({ where: { id: offeringId } }))
}

const offeringSummary = {
  id: true,
  creditUnits: true,
  semesterId: true,
  course: { select: { id: true, code: true, title: true, departmentId: true } },
  lecturers: {
    select: {
      lecturer: {
        select: { id: true, staffNumber: true, user: { select: { firstName: true, lastName: true } } },
      },
    },
  },
} as const

/** Offerings in a semester: a department admin sees their department's, a super admin all. */
export async function listOfferings(db: Db, actor: Actor, input: unknown) {
  const { semesterId, departmentId } = parseInput(
    z.object({ semesterId: id, departmentId: id.optional() }),
    input
  )
  await requirePermission(db, actor, P.OFFERING_MANAGE)
  const scope = await resolveAdminScope(db, actor)

  if (scope.kind === "department" && departmentId && departmentId !== scope.departmentId) {
    throw forbidden("This record belongs to another department.")
  }
  const scopedDepartment = scope.kind === "department" ? scope.departmentId : departmentId

  return db.courseOffering.findMany({
    where: {
      semesterId,
      ...(scopedDepartment ? { course: { departmentId: scopedDepartment } } : {}),
    },
    select: offeringSummary,
    orderBy: { course: { code: "asc" } },
  })
}

// ---------------------------------------------------------------------------
// Lecturer allocation
// ---------------------------------------------------------------------------

const allocationInput = z.object({ offeringId: id, lecturerId: id })

/**
 * Assigns a lecturer to an offering. A department admin may only use lecturers
 * from their own department on offerings their department owns; a super admin
 * may allocate across departments.
 */
export async function assignLecturer(db: Db, actor: Actor, input: unknown) {
  const { offeringId, lecturerId } = parseInput(allocationInput, input)
  const offering = found(
    await db.courseOffering.findUnique({
      where: { id: offeringId },
      select: { course: { select: { departmentId: true } } },
    }),
    "Course offering"
  )
  const ownerDepartmentId = offering.course.departmentId
  await requireDepartmentAccess(db, actor, P.OFFERING_ASSIGN_LECTURER, ownerDepartmentId)

  const lecturer = found(
    await db.lecturerProfile.findUnique({
      where: { id: lecturerId },
      select: { departmentId: true },
    }),
    "Lecturer"
  )
  if (actor.role !== "SUPER_ADMIN" && lecturer.departmentId !== ownerDepartmentId) {
    throw forbidden("You can only assign lecturers from your own department.")
  }

  return guard(() =>
    db.courseLecturer.upsert({
      where: { offeringId_lecturerId: { offeringId, lecturerId } },
      create: { offeringId, lecturerId },
      update: {},
    })
  )
}

export async function unassignLecturer(db: Db, actor: Actor, input: unknown) {
  const { offeringId, lecturerId } = parseInput(allocationInput, input)
  const offering = found(
    await db.courseOffering.findUnique({
      where: { id: offeringId },
      select: { course: { select: { departmentId: true } } },
    }),
    "Course offering"
  )
  await requireDepartmentAccess(
    db,
    actor,
    P.OFFERING_ASSIGN_LECTURER,
    offering.course.departmentId
  )
  const { count } = await db.courseLecturer.deleteMany({ where: { offeringId, lecturerId } })
  if (count === 0) found(null, "Lecturer allocation")
  return { offeringId, lecturerId }
}

/** The offerings assigned to the signed-in lecturer. */
export async function listMyOfferings(db: Db, actor: Actor, input: unknown) {
  const { semesterId } = parseInput(z.object({ semesterId: id }), input)
  await requirePermission(db, actor, P.CLASSLIST_VIEW_ASSIGNED)
  const lecturer = await requireLecturerProfile(db, actor)
  return db.courseOffering.findMany({
    where: { semesterId, lecturers: { some: { lecturerId: lecturer.id } } },
    select: offeringSummary,
    orderBy: { course: { code: "asc" } },
  })
}
