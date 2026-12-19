"use client"

import Link from "next/link"
import * as React from "react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react"

import { useIsMobile } from "@/hooks/use-mobile"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type {
  AdministratorRow,
  CourseRow,
  Directory,
  LecturerRow,
  StudentRow,
} from "@/src/server/academic/directory"

const PAGE_SIZE = 10
const NOT_SET = <span className="text-muted-foreground">Not set</span>

type Column<T> = { header: string; cell: (row: T) => React.ReactNode; hideOnSmall?: boolean }
type Detail = { label: string; value: React.ReactNode }

type TabConfig<T extends { id: string }> = {
  rows: T[]
  total: number
  noun: string
  columns: Column<T>[]
  /** Text the search box matches against. */
  searchText: (row: T) => string
  title: (row: T) => string
  subtitle: (row: T) => string
  details: (row: T) => Detail[]
}

const orNotSet = (value: string | null | undefined) => value || NOT_SET

const status = (active: boolean) => (
  <Badge variant={active ? "outline" : "secondary"}>{active ? "Active" : "Deactivated"}</Badge>
)

const chips = (values: string[], empty = "None") =>
  values.length ? (
    <span className="flex flex-wrap gap-1">
      {values.map((v) => (
        <Badge key={v} variant="outline" className="font-mono">
          {v}
        </Badge>
      ))}
    </span>
  ) : (
    <span className="text-muted-foreground">{empty}</span>
  )

const roleLabel = { SUPER_ADMIN: "Super admin", DEPARTMENT_ADMIN: "Department admin" } as const

function studentTab(rows: StudentRow[], total: number): TabConfig<StudentRow> {
  return {
    rows,
    total,
    noun: "students",
    searchText: (r) =>
      [r.name, r.email, r.matricNumber, r.program, r.department, r.faculty, r.level, ...r.courses]
        .filter(Boolean)
        .join(" "),
    title: (r) => r.name,
    subtitle: (r) => r.email,
    columns: [
      { header: "Name", cell: (r) => <span className="font-medium">{r.name}</span> },
      { header: "Matric number", cell: (r) => orNotSet(r.matricNumber) },
      { header: "Program", cell: (r) => orNotSet(r.program), hideOnSmall: true },
      { header: "Level", cell: (r) => orNotSet(r.level), hideOnSmall: true },
      { header: "Units", cell: (r) => <span className="tabular-nums">{r.units}</span> },
      { header: "Status", cell: (r) => status(r.active) },
    ],
    details: (r) => [
      { label: "Email", value: r.email },
      { label: "Matric number", value: orNotSet(r.matricNumber) },
      { label: "Program", value: orNotSet(r.program) },
      { label: "Department", value: orNotSet(r.department) },
      { label: "Faculty", value: orNotSet(r.faculty) },
      { label: "Entry session", value: orNotSet(r.entrySession) },
      { label: "Current level", value: orNotSet(r.level) },
      { label: "Latest enrollment", value: orNotSet(r.semester) },
      { label: "Registered courses", value: chips(r.courses, "No registrations") },
      { label: "Registered credit units", value: <span className="tabular-nums">{r.units}</span> },
      { label: "Account", value: status(r.active) },
      { label: "Created", value: r.joined },
    ],
  }
}

function lecturerTab(rows: LecturerRow[], total: number, semester: string | null): TabConfig<LecturerRow> {
  return {
    rows,
    total,
    noun: "lecturers",
    searchText: (r) =>
      [r.name, r.email, r.staffNumber, r.department, r.faculty, ...r.courses].filter(Boolean).join(" "),
    title: (r) => r.name,
    subtitle: (r) => r.email,
    columns: [
      { header: "Name", cell: (r) => <span className="font-medium">{r.name}</span> },
      { header: "Staff number", cell: (r) => orNotSet(r.staffNumber) },
      { header: "Department", cell: (r) => orNotSet(r.department), hideOnSmall: true },
      { header: "Courses", cell: (r) => <span className="tabular-nums">{r.courses.length}</span> },
      { header: "Status", cell: (r) => status(r.active) },
    ],
    details: (r) => [
      { label: "Email", value: r.email },
      { label: "Staff number", value: orNotSet(r.staffNumber) },
      { label: "Department", value: orNotSet(r.department) },
      { label: "Faculty", value: orNotSet(r.faculty) },
      {
        label: semester ? `Courses (${semester})` : "Courses",
        value: chips(r.courses, semester ? "None assigned" : "No active semester"),
      },
      { label: "Account", value: status(r.active) },
      { label: "Created", value: r.joined },
    ],
  }
}

function administratorTab(rows: AdministratorRow[], total: number): TabConfig<AdministratorRow> {
  const scope = (r: AdministratorRow) =>
    r.role === "SUPER_ADMIN" ? "University-wide" : (r.department ?? "No department assigned")
  return {
    rows,
    total,
    noun: "administrators",
    searchText: (r) => [r.name, r.email, roleLabel[r.role], scope(r)].join(" "),
    title: (r) => r.name,
    subtitle: (r) => r.email,
    columns: [
      { header: "Name", cell: (r) => <span className="font-medium">{r.name}</span> },
      { header: "Role", cell: (r) => <Badge variant="outline">{roleLabel[r.role]}</Badge> },
      { header: "Access", cell: scope, hideOnSmall: true },
      { header: "Status", cell: (r) => status(r.active) },
    ],
    details: (r) => [
      { label: "Email", value: r.email },
      { label: "Role", value: roleLabel[r.role] },
      { label: "Access", value: scope(r) },
      { label: "Account", value: status(r.active) },
      { label: "Created", value: r.joined },
    ],
  }
}

function courseTab(rows: CourseRow[], total: number, semester: string | null): TabConfig<CourseRow> {
  return {
    rows,
    total,
    noun: "courses",
    searchText: (r) =>
      [r.code, r.title, r.department, r.faculty, ...r.programs, ...(r.offering?.lecturers ?? [])].join(" "),
    title: (r) => `${r.code} · ${r.title}`,
    subtitle: (r) => r.department,
    columns: [
      { header: "Code", cell: (r) => <span className="font-mono font-medium">{r.code}</span> },
      { header: "Title", cell: (r) => r.title },
      { header: "Department", cell: (r) => r.department, hideOnSmall: true },
      { header: "Units", cell: (r) => <span className="tabular-nums">{r.units}</span> },
      {
        header: "Registered",
        cell: (r) => (r.offering ? <span className="tabular-nums">{r.offering.registered}</span> : "—"),
      },
    ],
    details: (r) => [
      { label: "Course code", value: r.code },
      { label: "Title", value: r.title },
      { label: "Credit units", value: <span className="tabular-nums">{r.units}</span> },
      { label: "Department", value: r.department },
      { label: "Faculty", value: r.faculty },
      { label: "Used by programs", value: chips(r.programs, "Not in any curriculum") },
      {
        label: semester ? `Offered in ${semester}` : "Offered this semester",
        value: r.offering ? "Yes" : semester ? "No" : "No active semester",
      },
      ...(r.offering
        ? [
            { label: "Lecturers", value: chips(r.offering.lecturers, "None assigned") },
            {
              label: "Students registered",
              value: <span className="tabular-nums">{r.offering.registered}</span>,
            },
          ]
        : []),
    ],
  }
}

function DirectoryTab<T extends { id: string }>({ config }: { config: TabConfig<T> }) {
  const isMobile = useIsMobile()
  const [query, setQuery] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [selected, setSelected] = React.useState<T | null>(null)

  const needle = query.trim().toLowerCase()
  const filtered = React.useMemo(
    () => (needle ? config.rows.filter((r) => config.searchText(r).toLowerCase().includes(needle)) : config.rows),
    [config, needle]
  )
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, pageCount - 1)
  const visible = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)

  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-sm">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
          placeholder={`Search ${config.noun}`}
          aria-label={`Search ${config.noun}`}
          className="pl-8"
        />
      </div>

      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              {config.columns.map((c) => (
                <TableHead key={c.header} className={c.hideOnSmall ? "hidden md:table-cell" : undefined}>
                  {c.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length ? (
              visible.map((row) => (
                <TableRow
                  key={row.id}
                  className="cursor-pointer"
                  tabIndex={0}
                  onClick={() => setSelected(row)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      setSelected(row)
                    }
                  }}
                >
                  {config.columns.map((c) => (
                    <TableCell key={c.header} className={c.hideOnSmall ? "hidden md:table-cell" : undefined}>
                      {c.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={config.columns.length} className="h-24 text-center text-muted-foreground">
                  {config.rows.length ? `No ${config.noun} match your search.` : `No ${config.noun} yet.`}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-4 text-sm">
        <div className="text-muted-foreground">
          {filtered.length.toLocaleString()} of {config.total.toLocaleString()} {config.noun}
          {config.total > config.rows.length && ` (showing the first ${config.rows.length.toLocaleString()})`}
        </div>
        <div className="flex items-center gap-2">
          <span className="font-medium">
            Page {current + 1} of {pageCount}
          </span>
          <Button variant="outline" size="icon" className="hidden size-8 lg:flex" disabled={current === 0} onClick={() => setPage(0)}>
            <span className="sr-only">Go to first page</span>
            <ChevronsLeftIcon />
          </Button>
          <Button variant="outline" size="icon" className="size-8" disabled={current === 0} onClick={() => setPage(current - 1)}>
            <span className="sr-only">Go to previous page</span>
            <ChevronLeftIcon />
          </Button>
          <Button variant="outline" size="icon" className="size-8" disabled={current >= pageCount - 1} onClick={() => setPage(current + 1)}>
            <span className="sr-only">Go to next page</span>
            <ChevronRightIcon />
          </Button>
          <Button variant="outline" size="icon" className="hidden size-8 lg:flex" disabled={current >= pageCount - 1} onClick={() => setPage(pageCount - 1)}>
            <span className="sr-only">Go to last page</span>
            <ChevronsRightIcon />
          </Button>
        </div>
      </div>

      <Drawer
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
        swipeDirection={isMobile ? "down" : "right"}
      >
        <DrawerContent>
          {selected && (
            <>
              <DrawerHeader className="gap-1">
                <DrawerTitle>{config.title(selected)}</DrawerTitle>
                <DrawerDescription>{config.subtitle(selected)}</DrawerDescription>
              </DrawerHeader>
              <div className="flex flex-col gap-3 overflow-y-auto px-4 pb-6 text-sm">
                {config.details(selected).map((d, i) => (
                  <React.Fragment key={d.label}>
                    {i > 0 && <Separator />}
                    <div className="grid gap-1">
                      <div className="text-xs text-muted-foreground">{d.label}</div>
                      <div className="font-medium break-words">{d.value}</div>
                    </div>
                  </React.Fragment>
                ))}
              </div>
            </>
          )}
        </DrawerContent>
      </Drawer>
    </div>
  )
}

export function DirectoryTable({ directory }: { directory: Directory }) {
  const tabs = [
    { value: "students", label: "Students", total: directory.students.total, content: <DirectoryTab config={studentTab(directory.students.rows, directory.students.total)} /> },
    { value: "lecturers", label: "Lecturers", total: directory.lecturers.total, content: <DirectoryTab config={lecturerTab(directory.lecturers.rows, directory.lecturers.total, directory.activeSemester)} /> },
    ...(directory.administrators
      ? [{ value: "administrators", label: "Administrators", total: directory.administrators.total, content: <DirectoryTab config={administratorTab(directory.administrators.rows, directory.administrators.total)} /> }]
      : []),
    { value: "courses", label: "Courses", total: directory.courses.total, content: <DirectoryTab config={courseTab(directory.courses.rows, directory.courses.total, directory.activeSemester)} /> },
  ]
  const [tab, setTab] = React.useState<string>("students")

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="w-full flex-col justify-start gap-6">
      <div className="flex items-center justify-between px-4 lg:px-6">
        <Label htmlFor="view-selector" className="sr-only">
          View
        </Label>
        <Select
          value={tab}
          onValueChange={(v) => v && setTab(v)}
          items={tabs.map((t) => ({ label: t.label, value: t.value }))}
        >
          <SelectTrigger className="flex w-fit @4xl/main:hidden" size="sm" id="view-selector">
            <SelectValue placeholder="Select a view" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {tabs.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <TabsList className="hidden **:data-[slot=badge]:size-5 **:data-[slot=badge]:rounded-full **:data-[slot=badge]:bg-muted-foreground/30 **:data-[slot=badge]:px-1 @4xl/main:flex">
          {tabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label} <Badge variant="secondary">{t.total}</Badge>
            </TabsTrigger>
          ))}
        </TabsList>
        {directory.scope === "university" && (
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/admin/create-user" />}>
            <PlusIcon />
            <span className="hidden lg:inline">Add user</span>
          </Button>
        )}
      </div>
      {tabs.map((t) => (
        <TabsContent key={t.value} value={t.value} className="relative flex flex-col gap-4 px-4 lg:px-6">
          {/* A tab's state (search, page) resets when switching away, by design. */}
          {t.content}
        </TabsContent>
      ))}
    </Tabs>
  )
}
