import {
  requirePermission,
  resolveAdminScope,
  type Actor,
  type Db,
} from "@/src/server/authz/authorize"
import { PERMISSIONS } from "@/src/server/authz/permissions"

export type DashboardStats = {
  scope: "university" | "department"
  /** Department name for a department admin; null for a super admin. */
  departmentName: string | null
  students: number
  lecturers: number
  courses: number
  /** Registered (not withdrawn) course registrations in the active semester. */
  registrations: number
  /** Departments in the university, or programs in the admin's department. */
  groups: number
  activeSemester: string | null
}

/**
 * Headline counts for the admin dashboard. A super admin sees university-wide
 * totals; a department admin sees only their own department's. Students and
 * lecturers are counted by their active accounts.
 */
export async function getDashboardStats(db: Db, actor: Actor): Promise<DashboardStats> {
  const scope = await resolveAdminScope(db, actor)
  await requirePermission(
    db,
    actor,
    scope.kind === "university"
      ? PERMISSIONS.REGISTRATION_VIEW_UNIVERSITY
      : PERMISSIONS.REGISTRATION_VIEW_DEPARTMENT
  )

  const activeSemester = await db.semester.findFirst({
    where: { status: "ACTIVE" },
    orderBy: { registrationOpensAt: "desc" },
    select: { id: true, number: true, session: { select: { name: true } } },
  })
  const semesterLabel = activeSemester
    ? `${activeSemester.session.name}, semester ${activeSemester.number}`
    : null
  const inActiveSemester = activeSemester
    ? { semesterId: activeSemester.id, status: "REGISTERED" as const }
    : { semesterId: "00000000-0000-0000-0000-000000000000", status: "REGISTERED" as const }

  if (scope.kind === "university") {
    const [students, lecturers, courses, registrations, groups] = await Promise.all([
      db.user.count({ where: { role: "STUDENT", isActive: true } }),
      db.user.count({ where: { role: "LECTURER", isActive: true } }),
      db.course.count(),
      db.courseRegistration.count({ where: inActiveSemester }),
      db.department.count(),
    ])
    return {
      scope: "university",
      departmentName: null,
      students,
      lecturers,
      courses,
      registrations,
      groups,
      activeSemester: semesterLabel,
    }
  }

  const departmentId = scope.departmentId
  const [department, students, lecturers, courses, registrations, groups] = await Promise.all([
    db.department.findUnique({ where: { id: departmentId }, select: { name: true } }),
    db.studentProfile.count({
      where: { program: { departmentId }, user: { isActive: true } },
    }),
    db.lecturerProfile.count({ where: { departmentId, user: { isActive: true } } }),
    db.course.count({ where: { departmentId } }),
    db.courseRegistration.count({
      where: {
        ...inActiveSemester,
        enrollment: { programLevel: { program: { departmentId } } },
      },
    }),
    db.program.count({ where: { departmentId } }),
  ])
  return {
    scope: "department",
    departmentName: department?.name ?? null,
    students,
    lecturers,
    courses,
    registrations,
    groups,
    activeSemester: semesterLabel,
  }
}
