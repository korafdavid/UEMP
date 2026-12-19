import { randomUUID } from "node:crypto"

import type { Role } from "@/src/generated/prisma/client"
import type { Actor, Db } from "@/src/server/authz/authorize"
import { seedPermissions } from "@/src/server/authz/seed"

/**
 * A small university for authorization and registration tests.
 *
 *   Department A (program PA: levels 100, 200)      Department B (program PB: level 100)
 *     courses cA1 (3u), cA2 (2u), cA3 (4u)            course  cB1 (3u)
 *
 *   PA level 100 semester 1: cA1 compulsory, cA2 elective, cB1 elective (owned by B)
 *   PA level 200 semester 1: cA3          PB level 100 semester 1: cB1 compulsory
 *
 * Every course has an offering in the active semester. lecturerA teaches oA1.
 * studentA and studentA2 are enrolled in PA/100; studentB in PB/100.
 */
export async function buildAcademicFixture(db: Db, options: { now?: Date } = {}) {
  const now = options.now ?? new Date()
  const day = 24 * 60 * 60 * 1000
  // Short suffix keeps unique codes from colliding with real data.
  const sfx = randomUUID().slice(0, 8).toUpperCase()
  const uuid = () => randomUUID()

  await seedPermissions(db)

  const ids = {
    faculty: uuid(),
    deptA: uuid(),
    deptB: uuid(),
    programA: uuid(),
    programB: uuid(),
    level100: uuid(),
    level200: uuid(),
    session: uuid(),
    semester: uuid(),
    courseA1: uuid(),
    courseA2: uuid(),
    courseA3: uuid(),
    courseB1: uuid(),
    offeringA1: uuid(),
    offeringA2: uuid(),
    offeringA3: uuid(),
    offeringB1: uuid(),
    userSuper: uuid(),
    userAdminA: uuid(),
    userAdminB: uuid(),
    userAdminNone: uuid(),
    userLecturerA: uuid(),
    userLecturerA2: uuid(),
    userLecturerB: uuid(),
    userStudentA: uuid(),
    userStudentA2: uuid(),
    userStudentB: uuid(),
    userStudentNoEnrollment: uuid(),
    lecturerA: uuid(),
    lecturerA2: uuid(),
    lecturerB: uuid(),
    studentA: uuid(),
    studentA2: uuid(),
    studentB: uuid(),
    studentNoEnrollment: uuid(),
    enrollmentA: uuid(),
    enrollmentA2: uuid(),
    enrollmentB: uuid(),
  }

  const user = (key: keyof typeof ids, role: Role, name: string) => ({
    id: ids[key],
    email: `${name}.${sfx}@fixture.test`.toLowerCase(),
    firstName: name,
    lastName: "Fixture",
    passwordHash: "not-a-real-hash",
    role,
  })

  await db.faculty.create({ data: { id: ids.faculty, code: `F${sfx}`, name: "Faculty" } })
  await db.department.createMany({
    data: [
      { id: ids.deptA, facultyId: ids.faculty, code: `DA${sfx}`, name: "Department A" },
      { id: ids.deptB, facultyId: ids.faculty, code: `DB${sfx}`, name: "Department B" },
    ],
  })
  await db.program.createMany({
    data: [
      { id: ids.programA, departmentId: ids.deptA, code: `PA${sfx}`, name: "Program A" },
      { id: ids.programB, departmentId: ids.deptB, code: `PB${sfx}`, name: "Program B" },
    ],
  })
  await db.academicLevel.createMany({
    data: [
      { id: ids.level100, code: `${sfx}-100`, name: "100 Level" },
      { id: ids.level200, code: `${sfx}-200`, name: "200 Level" },
    ],
  })
  await db.programLevel.createMany({
    data: [
      { programId: ids.programA, levelId: ids.level100 },
      { programId: ids.programA, levelId: ids.level200 },
      { programId: ids.programB, levelId: ids.level100 },
    ],
  })
  await db.academicSession.create({
    data: {
      id: ids.session,
      name: `S-${sfx}`,
      startsOn: new Date("2026-09-01T00:00:00Z"),
      endsOn: new Date("2027-07-31T00:00:00Z"),
    },
  })
  await db.semester.create({
    data: {
      id: ids.semester,
      sessionId: ids.session,
      number: 1,
      status: "ACTIVE",
      registrationOpensAt: new Date(now.getTime() - day),
      registrationClosesAt: new Date(now.getTime() + day),
    },
  })

  await db.user.createMany({
    data: [
      user("userSuper", "SUPER_ADMIN", "super"),
      user("userAdminA", "DEPARTMENT_ADMIN", "admina"),
      user("userAdminB", "DEPARTMENT_ADMIN", "adminb"),
      user("userAdminNone", "DEPARTMENT_ADMIN", "adminnone"),
      user("userLecturerA", "LECTURER", "lecturera"),
      user("userLecturerA2", "LECTURER", "lecturera2"),
      user("userLecturerB", "LECTURER", "lecturerb"),
      user("userStudentA", "STUDENT", "studenta"),
      user("userStudentA2", "STUDENT", "studenta2"),
      user("userStudentB", "STUDENT", "studentb"),
      user("userStudentNoEnrollment", "STUDENT", "studentnone"),
    ],
  })
  await db.departmentAdminAssignment.createMany({
    data: [
      { userId: ids.userAdminA, departmentId: ids.deptA },
      { userId: ids.userAdminB, departmentId: ids.deptB },
    ],
  })
  await db.lecturerProfile.createMany({
    data: [
      { id: ids.lecturerA, userId: ids.userLecturerA, staffNumber: `STA-${sfx}`, departmentId: ids.deptA },
      { id: ids.lecturerA2, userId: ids.userLecturerA2, staffNumber: `STA2-${sfx}`, departmentId: ids.deptA },
      { id: ids.lecturerB, userId: ids.userLecturerB, staffNumber: `STB-${sfx}`, departmentId: ids.deptB },
    ],
  })
  await db.studentProfile.createMany({
    data: [
      { id: ids.studentA, userId: ids.userStudentA, matricNumber: `MA-${sfx}`, programId: ids.programA, entrySessionId: ids.session },
      { id: ids.studentA2, userId: ids.userStudentA2, matricNumber: `MA2-${sfx}`, programId: ids.programA, entrySessionId: ids.session },
      { id: ids.studentB, userId: ids.userStudentB, matricNumber: `MB-${sfx}`, programId: ids.programB, entrySessionId: ids.session },
      { id: ids.studentNoEnrollment, userId: ids.userStudentNoEnrollment, matricNumber: `MN-${sfx}`, programId: ids.programA, entrySessionId: ids.session },
    ],
  })
  await db.studentSemesterEnrollment.createMany({
    data: [
      { id: ids.enrollmentA, studentId: ids.studentA, semesterId: ids.semester, programId: ids.programA, levelId: ids.level100 },
      { id: ids.enrollmentA2, studentId: ids.studentA2, semesterId: ids.semester, programId: ids.programA, levelId: ids.level100 },
      { id: ids.enrollmentB, studentId: ids.studentB, semesterId: ids.semester, programId: ids.programB, levelId: ids.level100 },
    ],
  })

  await db.course.createMany({
    data: [
      { id: ids.courseA1, departmentId: ids.deptA, code: `A1-${sfx}`, title: "A one", creditUnits: 3 },
      { id: ids.courseA2, departmentId: ids.deptA, code: `A2-${sfx}`, title: "A two", creditUnits: 2 },
      { id: ids.courseA3, departmentId: ids.deptA, code: `A3-${sfx}`, title: "A three", creditUnits: 4 },
      { id: ids.courseB1, departmentId: ids.deptB, code: `B1-${sfx}`, title: "B one", creditUnits: 3 },
    ],
  })
  await db.programCourse.createMany({
    data: [
      { programId: ids.programA, levelId: ids.level100, semesterNumber: 1, courseId: ids.courseA1, requirementType: "COMPULSORY" },
      { programId: ids.programA, levelId: ids.level100, semesterNumber: 1, courseId: ids.courseA2, requirementType: "ELECTIVE" },
      { programId: ids.programA, levelId: ids.level100, semesterNumber: 1, courseId: ids.courseB1, requirementType: "ELECTIVE" },
      { programId: ids.programA, levelId: ids.level200, semesterNumber: 1, courseId: ids.courseA3, requirementType: "COMPULSORY" },
      { programId: ids.programB, levelId: ids.level100, semesterNumber: 1, courseId: ids.courseB1, requirementType: "COMPULSORY" },
    ],
  })
  await db.courseOffering.createMany({
    data: [
      { id: ids.offeringA1, courseId: ids.courseA1, semesterId: ids.semester, creditUnits: 3 },
      { id: ids.offeringA2, courseId: ids.courseA2, semesterId: ids.semester, creditUnits: 2 },
      { id: ids.offeringA3, courseId: ids.courseA3, semesterId: ids.semester, creditUnits: 4 },
      { id: ids.offeringB1, courseId: ids.courseB1, semesterId: ids.semester, creditUnits: 3 },
    ],
  })
  await db.courseLecturer.create({
    data: { offeringId: ids.offeringA1, lecturerId: ids.lecturerA },
  })

  const actor = (key: keyof typeof ids, role: Role): Actor => ({ id: ids[key], role })

  return {
    ids,
    sfx,
    actors: {
      superAdmin: actor("userSuper", "SUPER_ADMIN"),
      adminA: actor("userAdminA", "DEPARTMENT_ADMIN"),
      adminB: actor("userAdminB", "DEPARTMENT_ADMIN"),
      adminNone: actor("userAdminNone", "DEPARTMENT_ADMIN"),
      lecturerA: actor("userLecturerA", "LECTURER"),
      lecturerA2: actor("userLecturerA2", "LECTURER"),
      lecturerB: actor("userLecturerB", "LECTURER"),
      studentA: actor("userStudentA", "STUDENT"),
      studentA2: actor("userStudentA2", "STUDENT"),
      studentB: actor("userStudentB", "STUDENT"),
      studentNoEnrollment: actor("userStudentNoEnrollment", "STUDENT"),
    },
  }
}

export type AcademicFixture = Awaited<ReturnType<typeof buildAcademicFixture>>

/** Removes everything buildAcademicFixture created. Only needed outside a rolled-back transaction. */
export async function destroyAcademicFixture(db: Db, fixture: AcademicFixture) {
  const { ids } = fixture
  const userIds = Object.entries(ids)
    .filter(([key]) => key.startsWith("user"))
    .map(([, value]) => value)

  await db.courseRegistration.deleteMany({ where: { semesterId: ids.semester } })
  await db.courseLecturer.deleteMany({ where: { offering: { semesterId: ids.semester } } })
  await db.courseOffering.deleteMany({ where: { semesterId: ids.semester } })
  await db.studentSemesterEnrollment.deleteMany({ where: { semesterId: ids.semester } })
  await db.programCourse.deleteMany({ where: { programId: { in: [ids.programA, ids.programB] } } })
  await db.course.deleteMany({ where: { departmentId: { in: [ids.deptA, ids.deptB] } } })
  await db.studentProfile.deleteMany({ where: { userId: { in: userIds } } })
  await db.lecturerProfile.deleteMany({ where: { userId: { in: userIds } } })
  await db.departmentAdminAssignment.deleteMany({ where: { userId: { in: userIds } } })
  await db.user.deleteMany({ where: { id: { in: userIds } } })
  await db.semester.deleteMany({ where: { id: ids.semester } })
  await db.academicSession.deleteMany({ where: { id: ids.session } })
  await db.programLevel.deleteMany({ where: { programId: { in: [ids.programA, ids.programB] } } })
  await db.academicLevel.deleteMany({ where: { id: { in: [ids.level100, ids.level200] } } })
  await db.program.deleteMany({ where: { id: { in: [ids.programA, ids.programB] } } })
  await db.department.deleteMany({ where: { id: { in: [ids.deptA, ids.deptB] } } })
  await db.faculty.deleteMany({ where: { id: ids.faculty } })
}
