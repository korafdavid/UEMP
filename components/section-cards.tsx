import {
  BookOpenIcon,
  ClipboardListIcon,
  GraduationCapIcon,
  UsersIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { DashboardStats } from "@/src/server/academic/stats"

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

export function SectionCards({ stats }: { stats: DashboardStats }) {
  const where = stats.scope === "university" ? "university-wide" : (stats.departmentName ?? "your department")

  const cards = [
    {
      label: "Total Students",
      value: stats.students,
      icon: GraduationCapIcon,
      headline: `Active student accounts`,
      detail: stats.scope === "university" ? "Across the whole university" : `In ${where}`,
    },
    {
      label: "Total Lecturers",
      value: stats.lecturers,
      icon: UsersIcon,
      headline: `Active lecturer accounts`,
      detail: stats.scope === "university" ? "Across the whole university" : `In ${where}`,
    },
    {
      label: "Total Courses",
      value: stats.courses,
      icon: BookOpenIcon,
      headline: "In the course catalog",
      detail:
        stats.scope === "university"
          ? `Across ${plural(stats.groups, "department")}`
          : `Across ${plural(stats.groups, "program")}`,
    },
    {
      label: "Course Registrations",
      value: stats.registrations,
      icon: ClipboardListIcon,
      headline: stats.activeSemester ? "Registered this semester" : "No active semester",
      detail: stats.activeSemester ?? "Registrations appear once a semester is active",
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 px-4 *:data-[slot=card]:bg-linear-to-t *:data-[slot=card]:from-primary/5 *:data-[slot=card]:to-card *:data-[slot=card]:shadow-xs lg:px-6 @xl/main:grid-cols-2 @5xl/main:grid-cols-4 dark:*:data-[slot=card]:bg-card">
      {cards.map(({ label, value, icon: Icon, headline, detail }) => (
        <Card key={label} className="@container/card">
          <CardHeader>
            <CardDescription>{label}</CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">
              {value.toLocaleString()}
            </CardTitle>
            <CardAction>
              <Badge variant="outline">
                <Icon />
              </Badge>
            </CardAction>
          </CardHeader>
          <CardFooter className="flex-col items-start gap-1.5 text-sm">
            <div className="line-clamp-1 font-medium">{headline}</div>
            <div className="text-muted-foreground">{detail}</div>
          </CardFooter>
        </Card>
      ))}
    </div>
  )
}
