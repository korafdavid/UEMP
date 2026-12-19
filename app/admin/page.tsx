import { ChartAreaInteractive } from "@/components/chart-area-interactive"
import { DashboardShell } from "@/components/dashboard-shell"
import { DataTable } from "@/components/data-table"
import { SectionCards } from "@/components/section-cards"
import { getDashboardStats } from "@/src/server/academic/stats"
import { requireDashboardAccess } from "@/src/server/auth/dal"
import { db } from "@/src/server/db"
import { AppError } from "@/src/server/errors"

import data from "./data.json"

export default async function Page() {
  const user = await requireDashboardAccess("/admin")

  let stats
  try {
    stats = await getDashboardStats(db, { id: user.id, role: user.role })
  } catch (err) {
    // A department admin without a department sees a message, not an error page.
    if (!(err instanceof AppError)) throw err
    return (
      <DashboardShell user={user} homeUrl="/admin" title="Admin Dashboard">
        <p className="px-4 py-6 text-sm text-muted-foreground lg:px-6">{err.message}</p>
      </DashboardShell>
    )
  }

  return (
    <DashboardShell user={user} homeUrl="/admin" title="Admin Dashboard">
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <SectionCards stats={stats} />
        <div className="px-4 lg:px-6">
          <ChartAreaInteractive />
        </div>
        <DataTable data={data} />
      </div>
    </DashboardShell>
  )
}
