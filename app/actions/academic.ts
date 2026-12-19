"use server"

import * as curriculum from "@/src/server/academic/curriculum"
import * as profiles from "@/src/server/academic/profiles"
import * as structure from "@/src/server/academic/structure"
import { withActor } from "@/src/server/auth/act"
import { db } from "@/src/server/db"

// Faculties and departments (super admin).

export async function createFaculty(input: unknown) {
  return withActor((actor) => structure.createFaculty(db, actor, input))
}
export async function updateFaculty(input: unknown) {
  return withActor((actor) => structure.updateFaculty(db, actor, input))
}
export async function deleteFaculty(input: unknown) {
  return withActor((actor) => structure.deleteFaculty(db, actor, input))
}
export async function createDepartment(input: unknown) {
  return withActor((actor) => structure.createDepartment(db, actor, input))
}
export async function updateDepartment(input: unknown) {
  return withActor((actor) => structure.updateDepartment(db, actor, input))
}
export async function deleteDepartment(input: unknown) {
  return withActor((actor) => structure.deleteDepartment(db, actor, input))
}
export async function assignDepartmentAdmin(input: unknown) {
  return withActor((actor) => structure.assignDepartmentAdmin(db, actor, input))
}

// Programs and levels.

export async function createProgram(input: unknown) {
  return withActor((actor) => structure.createProgram(db, actor, input))
}
export async function updateProgram(input: unknown) {
  return withActor((actor) => structure.updateProgram(db, actor, input))
}
export async function deleteProgram(input: unknown) {
  return withActor((actor) => structure.deleteProgram(db, actor, input))
}
export async function createLevel(input: unknown) {
  return withActor((actor) => structure.createLevel(db, actor, input))
}
export async function updateLevel(input: unknown) {
  return withActor((actor) => structure.updateLevel(db, actor, input))
}
export async function deleteLevel(input: unknown) {
  return withActor((actor) => structure.deleteLevel(db, actor, input))
}
export async function addProgramLevel(input: unknown) {
  return withActor((actor) => structure.addProgramLevel(db, actor, input))
}
export async function removeProgramLevel(input: unknown) {
  return withActor((actor) => structure.removeProgramLevel(db, actor, input))
}

// Sessions and semesters (super admin).

export async function createSession(input: unknown) {
  return withActor((actor) => structure.createSession(db, actor, input))
}
export async function updateSession(input: unknown) {
  return withActor((actor) => structure.updateSession(db, actor, input))
}
export async function deleteSession(input: unknown) {
  return withActor((actor) => structure.deleteSession(db, actor, input))
}
export async function createSemester(input: unknown) {
  return withActor((actor) => structure.createSemester(db, actor, input))
}
export async function updateSemester(input: unknown) {
  return withActor((actor) => structure.updateSemester(db, actor, input))
}
export async function deleteSemester(input: unknown) {
  return withActor((actor) => structure.deleteSemester(db, actor, input))
}

// Role permissions (super admin).

export async function listRolePermissions() {
  return withActor((actor) => structure.listRolePermissions(db, actor))
}
export async function grantRolePermission(input: unknown) {
  return withActor((actor) => structure.grantRolePermission(db, actor, input))
}
export async function revokeRolePermission(input: unknown) {
  return withActor((actor) => structure.revokeRolePermission(db, actor, input))
}

// Courses, curricula, offerings and lecturer allocation.

export async function createCourse(input: unknown) {
  return withActor((actor) => curriculum.createCourse(db, actor, input))
}
export async function updateCourse(input: unknown) {
  return withActor((actor) => curriculum.updateCourse(db, actor, input))
}
export async function deleteCourse(input: unknown) {
  return withActor((actor) => curriculum.deleteCourse(db, actor, input))
}
export async function addProgramCourse(input: unknown) {
  return withActor((actor) => curriculum.addProgramCourse(db, actor, input))
}
export async function updateProgramCourse(input: unknown) {
  return withActor((actor) => curriculum.updateProgramCourse(db, actor, input))
}
export async function removeProgramCourse(input: unknown) {
  return withActor((actor) => curriculum.removeProgramCourse(db, actor, input))
}
export async function createOffering(input: unknown) {
  return withActor((actor) => curriculum.createOffering(db, actor, input))
}
export async function deleteOffering(input: unknown) {
  return withActor((actor) => curriculum.deleteOffering(db, actor, input))
}
export async function listOfferings(input: unknown) {
  return withActor((actor) => curriculum.listOfferings(db, actor, input))
}
export async function assignLecturer(input: unknown) {
  return withActor((actor) => curriculum.assignLecturer(db, actor, input))
}
export async function unassignLecturer(input: unknown) {
  return withActor((actor) => curriculum.unassignLecturer(db, actor, input))
}
export async function listMyOfferings(input: unknown) {
  return withActor((actor) => curriculum.listMyOfferings(db, actor, input))
}

// Profiles and enrollment.

export async function getMyProfile() {
  return withActor((actor) => profiles.getMyProfile(db, actor))
}
export async function updateMyProfile(input: unknown) {
  return withActor((actor) => profiles.updateMyProfile(db, actor, input))
}
export async function createStudentProfile(input: unknown) {
  return withActor((actor) => profiles.createStudentProfile(db, actor, input))
}
export async function updateStudentProfile(input: unknown) {
  return withActor((actor) => profiles.updateStudentProfile(db, actor, input))
}
export async function createLecturerProfile(input: unknown) {
  return withActor((actor) => profiles.createLecturerProfile(db, actor, input))
}
export async function updateLecturerProfile(input: unknown) {
  return withActor((actor) => profiles.updateLecturerProfile(db, actor, input))
}
export async function createEnrollment(input: unknown) {
  return withActor((actor) => profiles.createEnrollment(db, actor, input))
}
