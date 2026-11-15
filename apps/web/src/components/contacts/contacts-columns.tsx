'use client'

import { Eye, Pencil, Trash2 } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Link } from "@tanstack/react-router"
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  tableFeatures,
} from "@tanstack/react-table"

import { Checkbox } from "@workspace/ui/components/checkbox"
import { Badge } from "@workspace/ui/components/badge"
import type { Contact, ContactStatus } from "./contacts-data"
import { contactStatusStyles } from "./contacts-data"
import type { useI18n } from "@/i18n"
import { countryLabel } from "@/lib/countries"
import { SECTOR_LABELS } from "@/lib/agent-profile"

// const columnHelper = createColumnHelper() as any

export const features = tableFeatures({
  rowSelectionFeature,
  rowSortingFeature,
  rowPaginationFeature,
  columnFilteringFeature,
  columnVisibilityFeature,
  globalFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  filteredRowModel: createFilteredRowModel(),
})

/** Colonnes proposées dans « Personnaliser les colonnes » (nom, sélection et actions restent fixes). */
export const TOGGLEABLE_COLUMNS = ["company", "email", "phone", "country", "status", "sector", "lastContacted", "owner", "tags"] as const

export function createContactsColumns(
  onDelete: (contact: Contact) => void,
  onEdit: ((contact: Contact) => void) | undefined,
  { t, tv, lang }: Pick<ReturnType<typeof useI18n>, "t" | "tv" | "lang">,
  onStatusChange?: (contact: Contact, status: "prospect" | "actif" | "inactif") => void,
  onSectorChange?: (contact: Contact, sector: string) => void,
) {
  return [
    {
      id: "select",
      header: ({ table }: any) => (
        <Checkbox
          checked={table.getIsAllPageRowsSelected?.() || (table.getIsSomePageRowsSelected?.() && "indeterminate")}
          onCheckedChange={(value: any) => table.toggleAllPageRowsSelected?.(!!value)}
          aria-label={t("contacts.selectAll")}
        />
      ),
      cell: ({ row }: any) => (
        <Checkbox
          checked={row.getIsSelected?.()}
          onCheckedChange={(value: any) => row.toggleSelected?.(!!value)}
          aria-label={t("contacts.selectRow")}
        />
      ),
    },
    {
      accessorKey: "name",
      meta: { className: "whitespace-normal" },
      header: () => t("contacts.col.name"),
      cell: ({ row }: any) => (
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-medium">
            {(row.original.name || "")
              .split(" ")
              .map((n: string) => n[0])
              .join("")
              .toUpperCase()
              .slice(0, 2)}
          </div>
          <span className="font-medium">{row.original.name}</span>
        </div>
      ),
    },
    {
      accessorKey: "company",
      meta: { className: "hidden md:table-cell" },
      header: () => t("contacts.col.company"),
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue() || '-'}</span>,
    },
    {
      accessorKey: "email",
      meta: { className: "hidden md:table-cell" },
      header: () => t("contacts.col.email"),
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue()}</span>,
    },
    {
      accessorKey: "phone",
      meta: { className: "hidden md:table-cell" },
      header: () => t("contacts.col.phone"),
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue()}</span>,
    },
    {
      accessorKey: "country",
      meta: { className: "hidden lg:table-cell" },
      header: () => t("contacts.col.country"),
      cell: (info: any) => <span className="whitespace-nowrap text-muted-foreground">{info.getValue() ? countryLabel(info.getValue(), lang) : '-'}</span>,
    },
    {
      accessorKey: "status",
      meta: { className: "hidden md:table-cell" },
      header: () => t("contacts.col.status"),
      cell: ({ row }: any) => {
        const status = row.original.status as ContactStatus
        if (!onStatusChange) {
          return (
            <Badge variant="outline" className={"font-medium " + (contactStatusStyles[status] || "")}>
              {tv("status", status === "Lead" ? "prospect" : status)}
            </Badge>
          )
        }
        return (
          <select
            aria-label={t("contacts.col.status")}
            value={status === "Lead" ? "prospect" : status}
            onChange={(e) => onStatusChange(row.original, e.target.value as "prospect" | "actif" | "inactif")}
            className={"h-7 rounded-md border bg-transparent px-1.5 text-xs font-medium " + (contactStatusStyles[status] || "")}
          >
            {["prospect", "actif", "inactif"].map((s) => (
              <option key={s} value={s}>
                {tv("status", s)}
              </option>
            ))}
          </select>
        )
      },
      filterFn: (row: any, _columnId: string, filterValue: any) => {
        if (!filterValue || filterValue === "all") return true
        return row.original.status === filterValue
      },
    },
    {
      accessorKey: "sector",
      meta: { className: "hidden lg:table-cell" },
      header: () => t("contacts.col.sector"),
      cell: ({ row }: any) => {
        const sector = (row.original.sector as string | undefined) ?? ""
        if (!onSectorChange) {
          if (!sector) return <span className="text-muted-foreground">-</span>
          return <span className="text-muted-foreground">{SECTOR_LABELS[sector as keyof typeof SECTOR_LABELS]?.[lang === "en" ? "en" : "fr"] ?? sector}</span>
        }
        return (
          <select
            aria-label={t("contacts.col.sector")}
            value={sector}
            onChange={(e) => onSectorChange(row.original, e.target.value)}
            className="h-7 rounded-md border bg-transparent px-1.5 text-xs text-muted-foreground"
          >
            <option value="">-</option>
            {Object.keys(SECTOR_LABELS).map((s) => (
              <option key={s} value={s}>
                {SECTOR_LABELS[s as keyof typeof SECTOR_LABELS][lang === "en" ? "en" : "fr"]}
              </option>
            ))}
          </select>
        )
      },
      filterFn: (row: any, _columnId: string, filterValue: any) => {
        if (!filterValue || filterValue === "all") return true
        return row.original.sector === filterValue
      },
    },
    {
      accessorKey: "lastContacted",
      meta: { className: "hidden md:table-cell" },
      header: () => t("contacts.col.last"),
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue() || t("contacts.never")}</span>,
    },
    {
      accessorKey: "owner",
      meta: { className: "hidden lg:table-cell" },
      header: () => t("contacts.col.owner"),
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue() || "-"}</span>,
    },
    {
      accessorKey: "tags",
      meta: { className: "hidden lg:table-cell" },
      header: () => t("contacts.col.tags"),
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue() || "-"}</span>,
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("contacts.col.actions")}</span>,
      cell: ({ row }: any) => (
        <div className="flex items-center justify-end gap-1">
          <Link to="/contacts/$contactId" params={{ contactId: row.original.id }} aria-label={t("contacts.viewAria", { name: row.original.name })} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-sm transition-colors hover:bg-accent hover:text-accent-foreground">
            <Eye className="size-4" />
          </Link>
          {onEdit && (
            <Button variant="ghost" size="icon" aria-label={t("contacts.editAria", { name: row.original.name })} onClick={() => onEdit(row.original)}>
              <Pencil className="size-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label={t("contacts.archiveAria", { name: row.original.name })} onClick={() => onDelete(row.original)}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ] as any
}
