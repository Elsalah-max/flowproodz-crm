'use client'

import { Eye, Pencil, Trash2 } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Link } from "@tanstack/react-router"
import {
  columnFilteringFeature,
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

// const columnHelper = createColumnHelper() as any

export const features = tableFeatures({
  rowSelectionFeature,
  rowSortingFeature,
  rowPaginationFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  filteredRowModel: createFilteredRowModel(),
})

export function createContactsColumns(
  onDelete: (contact: Contact) => void,
  onEdit?: (contact: Contact) => void,
) {
  return [
    {
      id: "select",
      header: ({ table }: any) => (
        <Checkbox
          checked={table.getIsAllPageRowsSelected?.() || (table.getIsSomePageRowsSelected?.() && "indeterminate")}
          onCheckedChange={(value: any) => table.toggleAllPageRowsSelected?.(!!value)}
          aria-label="Select all"
        />
      ),
      cell: ({ row }: any) => (
        <Checkbox
          checked={row.getIsSelected?.()}
          onCheckedChange={(value: any) => row.toggleSelected?.(!!value)}
          aria-label="Select row"
        />
      ),
    },
    {
      accessorKey: "name",
      header: "Nom",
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
      header: "Entreprise",
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue() || '-'}</span>,
    },
    {
      accessorKey: "email",
      header: "Email",
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue()}</span>,
    },
    {
      accessorKey: "phone",
      header: "Téléphone",
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue()}</span>,
    },
    {
      accessorKey: "status",
      header: "Statut",
      cell: (info: any) => {
        const status = info.getValue() as ContactStatus
        const labelMap: any = { prospect: 'Prospect', actif: 'Actif', inactif: 'Inactif', Lead: 'Prospect' }
        return (
          <Badge variant="outline" className={"font-medium " + (contactStatusStyles[status] || "")}>
            {labelMap[status] || status}
          </Badge>
        )
      },
      filterFn: (row: any, _columnId: string, filterValue: any) => {
        if (!filterValue || filterValue === "all" || filterValue === "Tous") return true
        const map: any = { Prospects: 'prospect', Actifs: 'actif', Inactifs: 'inactif' }
        return row.original.status === map[filterValue] || row.original.status === filterValue
      },
    },
    {
      accessorKey: "lastContacted",
      header: "Dernier contact",
      cell: (info: any) => <span className="text-muted-foreground">{info.getValue() || 'Non contacté'}</span>,
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }: any) => (
        <div className="flex items-center justify-end gap-1">
          <Link to="/contacts/$contactId" params={{ contactId: row.original.id }} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-sm transition-colors hover:bg-accent hover:text-accent-foreground">
            <Eye className="size-4" />
          </Link>
          {onEdit && (
            <Button variant="ghost" size="icon" onClick={() => onEdit(row.original)}>
              <Pencil className="size-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={() => onDelete(row.original)}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ] as any
}
