import {
  requirePermission,
  resolveAdminScope,
  type Actor,
  type AdminScope,
  type Db,
} from "@/src/server/authz/authorize"
import { PERMISSIONS } from "@/src/server/authz/permissions"

/** Rows loaded per tab. The page says so when a tab has more than this. */
export const DIRECTORY_LIMIT = 500

/** A well-formed UUID that matches no row, for "nothing" filters on uuid columns. */
const NO_MATCH = "00000000-0000-0000-0000-000000000000"

const date = (value: Date) => value.toISOString().slice(0, 10)
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`

export type StudentRow = {
  id: string
  name: string
  email: string
  active: boolean
  joined: string
  matricNumber: string | null
  program: string | null
  department: string | null
  faculty: string | null
  entrySession: string | null
  level: string | null
  /** The semester of the student's most recent enrollment. */
  semester: string | null
  courses: string[]
  units: number
}

export type LecturerRow = {
  id: string
  name: string
  email: string
  active: boolean
  joined: string
  staffNumber: string | null
  department: string | null
  faculty: string | null
  /** Offerings assigned in the active semester. */
  courses: string[]
}

export type AdministratorRow = {
  id: string
  name: string
  email: string
  active: boolean
  joined: string
  role: "SUPER_ADMIN" | "DEPARTMENT_ADMIN"
  department: string | null
}

export type CourseRow = {
  id: string
  code: string
  title: string
  units: number
  department: string
  faculty: string
  programs: string[]
  /** Active-semester offering details, or null when it is not offered. */
  offering: { lecturers: string[]; registered: number } | null
}

export type Directory = {
  scope: AdminScope["kind"]
  activeSemester: string | null
  students: { rows: StudentRow[]; total: number }
  lecturers: { rows: LecturerRow[]; total: number }
  /** Only super admins can list administrators. */
  administrators: { rows: AdministratorRow[]; total: number } | null
  courses: { rows: CourseRow[]; total: number }
}

/**
 * Profile data for the admin dashboard's tables. A super admin sees everyone;
 * a department admin sees only students of their department's programs, its
 * lecturers and the courses it owns, and cannot list administrators.
 */
export async function getDirectory(db: Db, actor: Actor): Promise<Directory> {
  const scope = await resolveAdminScope(db, actor)
  await requirePermission(
    db,
    actor,
    scope.kind === "university"
      ? PERMISSIONS.REGISTRATION_VIEW_UNIVERSITY
      : PERMISSIONS.REGISTRATION_VIEW_DEPARTMENT
  )
  const departmentId = scope.kind === "department" ? scope.departmentId : null

  const active = await db.semester.findFirst({
    where: { status: "ACTIVE" },
    orderBy: { registrationOpensAt: "desc" },
    select: { id: true, number: true, session: { select: { name: true } } },
  })

  // Super admins see every account with the role, even one whose academic profile
  // is not filled in yet; department admins only see profiled records in scope.
  const studentWhere = {
    role: "STUDENT" as const,
    ...(departmentId ? { studentProfile: { program: { departmentId } } } : {}),
  }
  const lecturerWhere = {
    role: "LECTURER" as const,
    ...(departmentId ? { lecturerProfile: { departmentId } } : {}),
  }
  const courseWhere = departmentId ? { departmentId } : {}

  const [
    studentUsers,
    studentTotal,
    lecturerUsers,
    lecturerTotal,
    administratorUsers,
    administratorTotal,
    courses,
    courseTotal,
  ] = await Promise.all([
    db.user.findMany({
      where: studentWhere,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      take: DIRECTORY_LIMIT,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        isActive: true,
        createdAt: true,
        studentProfile: {
          select: {
            matricNumber: true,
            entrySession: { select: { name: true } },
            program: {
              select: {
                code: true,
                name: true,
                department: { select: { name: true, faculty: { select: { name: true } } } },
              },
            },
            enrollments: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: {
                programLevel: { select: { level: { select: { name: true } } } },
                semester: { select: { number: true, session: { select: { name: true } } } },
                registrations: {
                  where: { status: "REGISTERED" },
                  select: {
                    offering: { select: { creditUnits: true, course: { select: { code: true } } } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    db.user.count({ where: studentWhere }),
    db.user.findMany({
      where: lecturerWhere,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      take: DIRECTORY_LIMIT,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        isActive: true,
        createdAt: true,
        lecturerProfile: {
          select: {
            staffNumber: true,
            department: { select: { name: true, faculty: { select: { name: true } } } },
            courses: {
              where: active ? { offering: { semesterId: active.id } } : { offeringId: NO_MATCH },
              select: { offering: { select: { course: { select: { code: true } } } } },
            },
          },
        },
      },
    }),
    db.user.count({ where: lecturerWhere }),
    departmentId
      ? Promise.resolve([])
      : db.user.findMany({
          where: { role: { in: ["SUPER_ADMIN", "DEPARTMENT_ADMIN"] } },
          orderBy: [{ role: "desc" }, { lastName: "asc" }, { firstName: "asc" }],
          take: DIRECTORY_LIMIT,
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            isActive: true,
            createdAt: true,
            role: true,
            departmentAssignment: { select: { department: { select: { name: true } } } },
          },
        }),
    departmentId
      ? Promise.resolve(0)
      : db.user.count({ where: { role: { in: ["SUPER_ADMIN", "DEPARTMENT_ADMIN"] } } }),
    db.course.findMany({
      where: courseWhere,
      orderBy: { code: "asc" },
      take: DIRECTORY_LIMIT,
      select: {
        id: true,
        code: true,
        title: true,
        creditUnits: true,
        department: { select: { name: true, faculty: { select: { name: true } } } },
        curricula: { select: { programLevel: { select: { program: { select: { code: true } } } } } },
        offerings: {
          where: active ? { semesterId: active.id } : { id: NO_MATCH },
          select: {
            lecturers: {
              select: { lecturer: { select: { user: { select: { firstName: true, lastName: true } } } } },
            },
            _count: { select: { registrations: { where: { status: "REGISTERED" } } } },
          },
        },
      },
    }),
    db.course.count({ where: courseWhere }),
  ])

  const students: StudentRow[] = studentUsers.map((u) => {
    const profile = u.studentProfile
    const enrollment = profile?.enrollments[0]
    return {
      id: u.id,
      name: fullName(u),
      email: u.email,
      active: u.isActive,
      joined: date(u.createdAt),
      matricNumber: profile?.matricNumber ?? null,
      program: profile ? `${profile.program.name} (${profile.program.code})` : null,
      department: profile?.program.department.name ?? null,
      faculty: profile?.program.department.faculty.name ?? null,
      entrySession: profile?.entrySession.name ?? null,
      level: enrollment?.programLevel.level.name ?? null,
      semester: enrollment
        ? `${enrollment.semester.session.name}, semester ${enrollment.semester.number}`
        : null,
      courses: enrollment?.registrations.map((r) => r.offering.course.code).sort() ?? [],
      units: enrollment?.registrations.reduce((sum, r) => sum + r.offering.creditUnits, 0) ?? 0,
    }
  })

  const lecturers: LecturerRow[] = lecturerUsers.map((u) => ({
    id: u.id,
    name: fullName(u),
    email: u.email,
    active: u.isActive,
    joined: date(u.createdAt),
    staffNumber: u.lecturerProfile?.staffNumber ?? null,
    department: u.lecturerProfile?.department.name ?? null,
    faculty: u.lecturerProfile?.department.faculty.name ?? null,
    courses: u.lecturerProfile?.courses.map((c) => c.offering.course.code).sort() ?? [],
  }))

  const administrators: AdministratorRow[] = administratorUsers.map((u) => ({
    id: u.id,
    name: fullName(u),
    email: u.email,
    active: u.isActive,
    joined: date(u.createdAt),
    role: u.role as AdministratorRow["role"],
    department: u.departmentAssignment?.department.name ?? null,
  }))

  const courseRows: CourseRow[] = courses.map((c) => {
    const offering = c.offerings[0]
    return {
      id: c.id,
      code: c.code,
      title: c.title,
      units: c.creditUnits,
      department: c.department.name,
      faculty: c.department.faculty.name,
      programs: [...new Set(c.curricula.map((x) => x.programLevel.program.code))].sort(),
      offering: offering
        ? {
            lecturers: offering.lecturers.map((l) => fullName(l.lecturer.user)),
            registered: offering._count.registrations,
          }
        : null,
    }
  })

  return {
    scope: scope.kind,
    activeSemester: active ? `${active.session.name}, semester ${active.number}` : null,
    students: { rows: students, total: studentTotal },
    lecturers: { rows: lecturers, total: lecturerTotal },
    administrators: departmentId ? null : { rows: administrators, total: administratorTotal },
    courses: { rows: courseRows, total: courseTotal },
  }
}
