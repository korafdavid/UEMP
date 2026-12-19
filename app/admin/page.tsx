import { ChartAreaInteractive } from "@/components/chart-area-interactive"
import { DashboardShell } from "@/components/dashboard-shell"
import { DirectoryTable } from "@/components/directory-table"
import { SectionCards } from "@/components/section-cards"
import { getDirectory } from "@/src/server/academic/directory"
import { getDashboardStats } from "@/src/server/academic/stats"
import { requireDashboardAccess } from "@/src/server/auth/dal"
import { db } from "@/src/server/db"
import { AppError } from "@/src/server/errors"

export default async function Page() {
  const user = await requireDashboardAccess("/admin")

  let stats, directory
  try {
    const actor = { id: user.id, role: user.role }
    ;[stats, directory] = await Promise.all([getDashboardStats(db, actor), getDirectory(db, actor)])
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
        <DirectoryTable directory={directory} />
      </div>
    </DashboardShell>
  )
}
