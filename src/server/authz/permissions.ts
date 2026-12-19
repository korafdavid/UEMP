import type { Role } from "@/src/generated/prisma/client"

/**
 * Every permission the application checks. The database table is seeded from
 * this list (see seed.ts), so code and data cannot drift apart silently.
 */
export const PERMISSIONS = {
  PROFILE_VIEW_OWN: "profile:view_own",
  PROFILE_UPDATE_OWN: "profile:update_own",
  FACULTY_MANAGE: "faculty:manage",
  DEPARTMENT_MANAGE: "department:manage",
  PROGRAM_MANAGE: "program:manage",
  LEVEL_MANAGE: "level:manage",
  SESSION_MANAGE: "session:manage",
  SEMESTER_MANAGE: "semester:manage",
  COURSE_MANAGE: "course:manage",
  CURRICULUM_MANAGE: "curriculum:manage",
  OFFERING_MANAGE: "offering:manage",
  OFFERING_ASSIGN_LECTURER: "offering:assign_lecturer",
  ELIGIBLE_COURSES_VIEW: "course:view_eligible",
  REGISTRATION_CREATE: "registration:create",
  REGISTRATION_WITHDRAW: "registration:withdraw",
  REGISTRATION_VIEW_OWN: "registration:view_own",
  CLASSLIST_VIEW_ASSIGNED: "classlist:view_assigned",
  REGISTRATION_VIEW_DEPARTMENT: "registration:view_department",
  REGISTRATION_VIEW_UNIVERSITY: "registration:view_university",
  ROLE_PERMISSION_MANAGE: "role_permission:manage",
  // Academic identity (matric/staff number, program, department, semester
  // placement) is never self-service; it needs one of these.
  STUDENT_PROFILE_MANAGE: "student_profile:manage",
  LECTURER_PROFILE_MANAGE: "lecturer_profile:manage",
  ENROLLMENT_MANAGE: "enrollment:manage",
} as const

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]

export const PERMISSION_DESCRIPTIONS: Record<PermissionCode, string> = {
  "profile:view_own": "View your own profile",
  "profile:update_own": "Update the personal profile fields you are permitted to change",
  "faculty:manage": "Create, update and delete faculties",
  "department:manage": "Create, update and delete departments and assign department administrators",
  "program:manage": "Manage programs in a department",
  "level:manage": "Manage academic levels and which levels a program offers",
  "session:manage": "Create, update and delete academic sessions",
  "semester:manage": "Create, update and delete semesters and their registration windows",
  "course:manage": "Manage the course catalog of a department",
  "curriculum:manage": "Manage program curricula (courses per program, level and semester)",
  "offering:manage": "Manage semester course offerings of a department",
  "offering:assign_lecturer": "Assign lecturers to course offerings",
  "course:view_eligible": "View the course offerings you are eligible to register for",
  "registration:create": "Register yourself for eligible course offerings",
  "registration:withdraw": "Withdraw yourself from registered course offerings",
  "registration:view_own": "View your own course registrations",
  "classlist:view_assigned": "View class lists for course offerings assigned to you",
  "registration:view_department": "View registrations and class lists within your department",
  "registration:view_university": "View registrations and class lists university-wide",
  "role_permission:manage": "Grant and revoke permissions for roles",
  "student_profile:manage": "Create students and change their academic identity",
  "lecturer_profile:manage": "Create lecturers and change their academic identity",
  "enrollment:manage": "Place students into a program and level for a semester",
}

/**
 * Permissions that only a SUPER_ADMIN may ever exercise. This is enforced in
 * code as well as through the role mapping, so editing role_permissions can
 * never hand university-wide control to another role.
 */
export const UNIVERSITY_ONLY_PERMISSIONS: ReadonlySet<PermissionCode> = new Set([
  PERMISSIONS.FACULTY_MANAGE,
  PERMISSIONS.DEPARTMENT_MANAGE,
  PERMISSIONS.SESSION_MANAGE,
  PERMISSIONS.SEMESTER_MANAGE,
  PERMISSIONS.ROLE_PERMISSION_MANAGE,
  PERMISSIONS.REGISTRATION_VIEW_UNIVERSITY,
])

const P = PERMISSIONS

const own = [P.PROFILE_VIEW_OWN, P.PROFILE_UPDATE_OWN]

const departmentAdmin = [
  ...own,
  P.PROGRAM_MANAGE,
  P.LEVEL_MANAGE,
  P.COURSE_MANAGE,
  P.CURRICULUM_MANAGE,
  P.OFFERING_MANAGE,
  P.OFFERING_ASSIGN_LECTURER,
  P.STUDENT_PROFILE_MANAGE,
  P.LECTURER_PROFILE_MANAGE,
  P.ENROLLMENT_MANAGE,
  P.REGISTRATION_VIEW_DEPARTMENT,
]

/** Default role-to-permission mapping applied by the seed. */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly PermissionCode[]> = {
  STUDENT: [
    ...own,
    P.ELIGIBLE_COURSES_VIEW,
    P.REGISTRATION_CREATE,
    P.REGISTRATION_WITHDRAW,
    P.REGISTRATION_VIEW_OWN,
  ],
  LECTURER: [...own, P.CLASSLIST_VIEW_ASSIGNED],
  DEPARTMENT_ADMIN: departmentAdmin,
  SUPER_ADMIN: Object.values(P),
}

export const ALL_PERMISSION_CODES: readonly PermissionCode[] = Object.values(P)
