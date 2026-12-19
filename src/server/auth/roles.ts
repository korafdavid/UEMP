import type { Role } from "@/src/generated/prisma/client"

export type DashboardPath = "/admin" | "/lecturer" | "/student"

/** Where each role lands after signing in. Both admin roles share the admin dashboard. */
export function dashboardPathFor(role: Role): DashboardPath {
  switch (role) {
    case "SUPER_ADMIN":
    case "DEPARTMENT_ADMIN":
      return "/admin"
    case "LECTURER":
      return "/lecturer"
    case "STUDENT":
      return "/student"
  }
}
