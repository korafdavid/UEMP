import "dotenv/config"

import { db } from "@/src/server/db"
import { seedPermissions } from "@/src/server/authz/seed"

/**
 * Sample academic data for development. Safe to run repeatedly: every insert is
 * skipped when its unique key already exists, so reruns add nothing and never
 * overwrite edits. It creates no users; it attaches profiles to the existing
 * testlecturer@gmail.com and teststudent@gmail.com accounts when they exist.
 */

const LEVELS = ["100", "200", "300", "400"]

const FACULTIES = [
  { code: "SCI", name: "Faculty of Science" },
  { code: "ENG", name: "Faculty of Engineering" },
]

const DEPARTMENTS = [
  { code: "CSC", name: "Computer Science", faculty: "SCI" },
  { code: "MTH", name: "Mathematics", faculty: "SCI" },
  { code: "EEE", name: "Electrical Engineering", faculty: "ENG" },
]

const PROGRAMS = [
  { code: "BSC-CSC", name: "B.Sc. Computer Science", department: "CSC" },
  { code: "BSC-MTH", name: "B.Sc. Mathematics", department: "MTH" },
  { code: "BENG-EEE", name: "B.Eng. Electrical Engineering", department: "EEE" },
]

const COURSES = [
  { code: "CSC101", title: "Introduction to Computing", units: 3, department: "CSC" },
  { code: "CSC102", title: "Introduction to Programming", units: 3, department: "CSC" },
  { code: "CSC201", title: "Data Structures and Algorithms", units: 3, department: "CSC" },
  { code: "CSC202", title: "Computer Organisation", units: 3, department: "CSC" },
  { code: "CSC301", title: "Operating Systems", units: 3, department: "CSC" },
  { code: "CSC302", title: "Database Systems", units: 3, department: "CSC" },
  { code: "MTH101", title: "Elementary Mathematics I", units: 3, department: "MTH" },
  { code: "MTH102", title: "Elementary Mathematics II", units: 3, department: "MTH" },
  { code: "MTH201", title: "Linear Algebra", units: 3, department: "MTH" },
  { code: "MTH202", title: "Calculus III", units: 3, department: "MTH" },
  { code: "EEE101", title: "Introduction to Electrical Engineering", units: 2, department: "EEE" },
  { code: "EEE102", title: "Circuit Theory I", units: 3, department: "EEE" },
  { code: "EEE201", title: "Electronics I", units: 3, department: "EEE" },
]

type Req = "COMPULSORY" | "ELECTIVE"
// [program, level, semester number, course, requirement]. Courses may belong to
// another department, e.g. Computer Science students take MTH101.
const CURRICULUM: [string, string, 1 | 2, string, Req][] = [
  ["BSC-CSC", "100", 1, "CSC101", "COMPULSORY"],
  ["BSC-CSC", "100", 1, "MTH101", "COMPULSORY"],
  ["BSC-CSC", "100", 1, "EEE101", "ELECTIVE"],
  ["BSC-CSC", "100", 2, "CSC102", "COMPULSORY"],
  ["BSC-CSC", "100", 2, "MTH102", "COMPULSORY"],
  ["BSC-CSC", "200", 1, "CSC201", "COMPULSORY"],
  ["BSC-CSC", "200", 1, "MTH201", "COMPULSORY"],
  ["BSC-CSC", "200", 2, "CSC202", "COMPULSORY"],
  ["BSC-CSC", "200", 2, "MTH202", "ELECTIVE"],
  ["BSC-CSC", "300", 1, "CSC301", "COMPULSORY"],
  ["BSC-CSC", "300", 2, "CSC302", "COMPULSORY"],
  ["BSC-MTH", "100", 1, "MTH101", "COMPULSORY"],
  ["BSC-MTH", "100", 1, "CSC101", "ELECTIVE"],
  ["BSC-MTH", "100", 2, "MTH102", "COMPULSORY"],
  ["BSC-MTH", "200", 1, "MTH201", "COMPULSORY"],
  ["BSC-MTH", "200", 2, "MTH202", "COMPULSORY"],
  ["BENG-EEE", "100", 1, "EEE101", "COMPULSORY"],
  ["BENG-EEE", "100", 1, "MTH101", "COMPULSORY"],
  ["BENG-EEE", "100", 2, "EEE102", "COMPULSORY"],
  ["BENG-EEE", "100", 2, "MTH102", "COMPULSORY"],
  ["BENG-EEE", "200", 1, "EEE201", "COMPULSORY"],
  ["BENG-EEE", "200", 1, "MTH201", "COMPULSORY"],
]

const LECTURER_EMAIL = "testlecturer@gmail.com"
const STUDENT_EMAIL = "teststudent@gmail.com"

function byKey<T extends { id: string }>(rows: T[], key: (row: T) => string) {
  return new Map(rows.map((row) => [key(row), row.id]))
}

async function main() {
  const perms = await seedPermissions(db)
  console.log(`permissions: ${perms.permissions}, role mappings: ${perms.mappings}`)

  await db.faculty.createMany({ data: FACULTIES, skipDuplicates: true })
  const faculty = byKey(await db.faculty.findMany(), (r) => r.code)

  await db.department.createMany({
    data: DEPARTMENTS.map((d) => ({ code: d.code, name: d.name, facultyId: faculty.get(d.faculty)! })),
    skipDuplicates: true,
  })
  const department = byKey(await db.department.findMany(), (r) => r.code)

  await db.program.createMany({
    data: PROGRAMS.map((p) => ({ code: p.code, name: p.name, departmentId: department.get(p.department)! })),
    skipDuplicates: true,
  })
  const program = byKey(await db.program.findMany(), (r) => r.code)

  await db.academicLevel.createMany({
    data: LEVELS.map((code) => ({ code, name: `${code} Level` })),
    skipDuplicates: true,
  })
  const level = byKey(await db.academicLevel.findMany(), (r) => r.code)

  await db.programLevel.createMany({
    data: PROGRAMS.flatMap((p) =>
      // Engineering and science programs here run levels 100-400.
      LEVELS.map((code) => ({ programId: program.get(p.code)!, levelId: level.get(code)! }))
    ),
    skipDuplicates: true,
  })

  // Session 2026/2027. Semester 1 is active with registration open until the end
  // of March 2027; semester 2 is planned. No credit cap is set: that is policy.
  await db.academicSession.createMany({
    data: [
      {
        name: "2026/2027",
        startsOn: new Date("2026-09-01T00:00:00Z"),
        endsOn: new Date("2027-07-31T00:00:00Z"),
      },
    ],
    skipDuplicates: true,
  })
  const session = await db.academicSession.findUniqueOrThrow({ where: { name: "2026/2027" } })

  await db.semester.createMany({
    data: [
      {
        sessionId: session.id,
        number: 1,
        status: "ACTIVE",
        registrationOpensAt: new Date("2026-09-01T00:00:00Z"),
        registrationClosesAt: new Date("2027-03-31T23:59:59Z"),
      },
      {
        sessionId: session.id,
        number: 2,
        status: "PLANNED",
        registrationOpensAt: new Date("2027-04-01T00:00:00Z"),
        registrationClosesAt: new Date("2027-05-31T23:59:59Z"),
      },
    ],
    skipDuplicates: true,
  })
  const semesters = await db.semester.findMany({ where: { sessionId: session.id } })
  const semester = new Map(semesters.map((s) => [s.number, s]))

  await db.course.createMany({
    data: COURSES.map((c) => ({
      code: c.code,
      title: c.title,
      creditUnits: c.units,
      departmentId: department.get(c.department)!,
    })),
    skipDuplicates: true,
  })
  const courses = await db.course.findMany()
  const course = byKey(courses, (r) => r.code)
  const unitsOf = new Map(courses.map((c) => [c.id, c.creditUnits]))

  await db.programCourse.createMany({
    data: CURRICULUM.map(([p, l, n, c, requirementType]) => ({
      programId: program.get(p)!,
      levelId: level.get(l)!,
      semesterNumber: n,
      courseId: course.get(c)!,
      requirementType,
    })),
    skipDuplicates: true,
  })

  // One offering per course in the semester its curriculum entry names.
  const offeringKeys = new Set(CURRICULUM.map(([, , n, c]) => `${c}|${n}`))
  await db.courseOffering.createMany({
    data: [...offeringKeys].map((key) => {
      const [code, n] = key.split("|")
      const courseId = course.get(code)!
      return {
        courseId,
        semesterId: semester.get(Number(n))!.id,
        creditUnits: unitsOf.get(courseId)!,
      }
    }),
    skipDuplicates: true,
  })
  const offerings = await db.courseOffering.findMany({
    where: { semesterId: { in: semesters.map((s) => s.id) } },
  })
  const offeringOf = (courseCode: string, n: 1 | 2) =>
    offerings.find((o) => o.courseId === course.get(courseCode) && o.semesterId === semester.get(n)!.id)!

  // People: profiles for the existing test accounts only.
  const lecturerUser = await db.user.findUnique({ where: { email: LECTURER_EMAIL } })
  if (lecturerUser?.role === "LECTURER") {
    await db.lecturerProfile.createMany({
      data: [
        { userId: lecturerUser.id, staffNumber: "STF/CSC/001", departmentId: department.get("CSC")! },
      ],
      skipDuplicates: true,
    })
    const lecturer = await db.lecturerProfile.findUniqueOrThrow({ where: { userId: lecturerUser.id } })
    await db.courseLecturer.createMany({
      data: [offeringOf("CSC101", 1), offeringOf("CSC201", 1), offeringOf("CSC102", 2)].map((o) => ({
        offeringId: o.id,
        lecturerId: lecturer.id,
      })),
      skipDuplicates: true,
    })
  } else {
    console.log(`skipped lecturer profile and allocations: no LECTURER user ${LECTURER_EMAIL}`)
  }

  const studentUser = await db.user.findUnique({ where: { email: STUDENT_EMAIL } })
  if (studentUser?.role === "STUDENT") {
    await db.studentProfile.createMany({
      data: [
        {
          userId: studentUser.id,
          matricNumber: "CSC/2026/001",
          programId: program.get("BSC-CSC")!,
          entrySessionId: session.id,
        },
      ],
      skipDuplicates: true,
    })
    const student = await db.studentProfile.findUniqueOrThrow({ where: { userId: studentUser.id } })
    await db.studentSemesterEnrollment.createMany({
      data: [
        {
          studentId: student.id,
          semesterId: semester.get(1)!.id,
          programId: program.get("BSC-CSC")!,
          levelId: level.get("100")!,
        },
      ],
      skipDuplicates: true,
    })
    const enrollment = await db.studentSemesterEnrollment.findUniqueOrThrow({
      where: { studentId_semesterId: { studentId: student.id, semesterId: semester.get(1)!.id } },
    })
    // Registered for three of the level-100 semester-1 courses, one cross-listed.
    await db.courseRegistration.createMany({
      data: [offeringOf("CSC101", 1), offeringOf("MTH101", 1), offeringOf("EEE101", 1)].map((o) => ({
        enrollmentId: enrollment.id,
        offeringId: o.id,
        semesterId: o.semesterId,
      })),
      skipDuplicates: true,
    })
  } else {
    console.log(`skipped student profile, enrollment and registrations: no STUDENT user ${STUDENT_EMAIL}`)
  }

  const counts = {
    faculties: await db.faculty.count(),
    departments: await db.department.count(),
    programs: await db.program.count(),
    academic_levels: await db.academicLevel.count(),
    program_levels: await db.programLevel.count(),
    academic_sessions: await db.academicSession.count(),
    semesters: await db.semester.count(),
    courses: await db.course.count(),
    program_courses: await db.programCourse.count(),
    course_offerings: await db.courseOffering.count(),
    course_lecturers: await db.courseLecturer.count(),
    course_registrations: await db.courseRegistration.count(),
  }
  console.table(counts)
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
