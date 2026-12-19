"use server"

import * as registration from "@/src/server/academic/registration"
import { withActor } from "@/src/server/auth/act"
import { db } from "@/src/server/db"

// Student operations.

export async function listEligibleOfferings(input: unknown) {
  return withActor((actor) => registration.listEligibleOfferings(db, actor, input))
}

export async function registerCourses(input: unknown) {
  return withActor((actor) => registration.registerCourses(db, actor, input))
}

export async function withdrawCourse(input: unknown) {
  return withActor((actor) => registration.withdrawCourse(db, actor, input))
}

export async function getMyRegistrations(input: unknown) {
  return withActor((actor) => registration.getMyRegistrations(db, actor, input))
}

// Lecturer and administrator operations.

export async function getClassList(input: unknown) {
  return withActor((actor) => registration.getClassList(db, actor, input))
}

export async function listRegistrations(input: unknown) {
  return withActor((actor) => registration.listRegistrations(db, actor, input))
}
