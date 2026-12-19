import type { Role } from "@/src/generated/prisma/client"
import type { db } from "@/src/server/db"
import { forbidden, notFound } from "@/src/server/errors"

import { UNIVERSITY_ONLY_PERMISSIONS, type PermissionCode } from "./permissions"

/** The project's configured client (it omits passwordHash by default). */
export type DbClient = typeof db

/**
 * The query surface of the client without connection or transaction control.
 * Both `db` and the `tx` handed out by `db.$transaction` satisfy it, so every
 * helper runs unchanged against either, and against a test transaction.
 */
export type Db = Omit<
  DbClient,
  "$connect" | "$disconnect" | "$on" | "$use" | "$extends" | "$transaction"
>

/** The authenticated user as far as authorization is concerned. */
export type Actor = { id: string; role: Role }

/**
 * Does the actor's role hold this permission? Permissions in
 * UNIVERSITY_ONLY_PERMISSIONS additionally require the SUPER_ADMIN role,
 * regardless of what role_permissions says.
 */
export async function hasPermission(db: Db, actor: Actor, code: PermissionCode) {
  if (UNIVERSITY_ONLY_PERMISSIONS.has(code) && actor.role !== "SUPER_ADMIN") return false
  const row = await db.rolePermission.findFirst({
    where: { role: actor.role, permission: { code } },
    select: { role: true },
  })
  return row !== null
}

export async function requirePermission(db: Db, actor: Actor, code: PermissionCode) {
  if (!(await hasPermission(db, actor, code))) {
    throw forbidden(`Your role does not have the "${code}" permission.`)
  }
}

/** Permission plus a hard SUPER_ADMIN requirement, for university-wide records. */
export async function requireUniversityAccess(db: Db, actor: Actor, code: PermissionCode) {
  await requirePermission(db, actor, code)
  if (actor.role !== "SUPER_ADMIN") {
    throw forbidden("Only a super admin can do this.")
  }
}

export type AdminScope = { kind: "university" } | { kind: "department"; departmentId: string }

/**
 * Where an administrator may act. Only the two admin roles have a scope:
 * SUPER_ADMIN is university-wide, DEPARTMENT_ADMIN is limited to the department
 * they are assigned to, and an unassigned DEPARTMENT_ADMIN has no access at all.
 */
export async function resolveAdminScope(db: Db, actor: Actor): Promise<AdminScope> {
  if (actor.role === "SUPER_ADMIN") return { kind: "university" }
  if (actor.role === "DEPARTMENT_ADMIN") {
    const assignment = await db.departmentAdminAssignment.findUnique({
      where: { userId: actor.id },
      select: { departmentId: true },
    })
    if (!assignment) throw forbidden("You have not been assigned to a department.")
    return { kind: "department", departmentId: assignment.departmentId }
  }
  throw forbidden("Administrator access is required.")
}

export function scopeAllows(scope: AdminScope, departmentId: string) {
  return scope.kind === "university" || scope.departmentId === departmentId
}

/**
 * Permission check plus the department boundary: the actor must hold `code`
 * and the record's department must be inside their scope.
 */
export async function requireDepartmentAccess(
  db: Db,
  actor: Actor,
  code: PermissionCode,
  departmentId: string
) {
  await requirePermission(db, actor, code)
  const scope = await resolveAdminScope(db, actor)
  if (!scopeAllows(scope, departmentId)) {
    throw forbidden("This record belongs to another department.")
  }
  return scope
}

/** The signed-in student's profile, resolved from the authenticated user only. */
export async function requireStudentProfile(db: Db, actor: Actor) {
  if (actor.role !== "STUDENT") throw forbidden("Only students can do this.")
  const profile = await db.studentProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true, programId: true, matricNumber: true },
  })
  if (!profile) throw notFound("Your student profile")
  return profile
}

/** The signed-in lecturer's profile, resolved from the authenticated user only. */
export async function requireLecturerProfile(db: Db, actor: Actor) {
  if (actor.role !== "LECTURER") throw forbidden("Only lecturers can do this.")
  const profile = await db.lecturerProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true, departmentId: true },
  })
  if (!profile) throw notFound("Your lecturer profile")
  return profile
}
