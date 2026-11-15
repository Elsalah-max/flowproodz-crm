import React from "react"
import { useTable } from "@tanstack/react-table"

import { createContactsColumns, features } from "./contacts-columns"
import { useI18n } from "@/i18n"
import { CONTACT_SECTORS } from "@/lib/contact-sectors"
import { setContactSector, setContactStatus } from "@/server/contacts"
import { toast } from "@/components/toast"
import { errorMessage } from "@/lib/format"
import type {Contact} from "./contacts-data";

export type ContactsTableInstance = any

export function useContactsTable(initialContacts: Contact[], onEdit?: (contact: Contact) => void) {
  const [data, setData] = React.useState<Contact[]>(initialContacts)

  React.useEffect(() => {
    setData(initialContacts)
  }, [initialContacts])

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [deleteTargets, setDeleteTargets] = React.useState<Contact[]>([])

  const [search, setSearch] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState("all")
  const [sectorFilter, setSectorFilter] = React.useState("all")

  const [columnVisibility, setColumnVisibility] = React.useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("contacts-columns")
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  React.useEffect(() => {
    try {
      localStorage.setItem("contacts-columns", JSON.stringify(columnVisibility))
    } catch {
      /* stockage indisponible : le choix vaut pour cette visite */
    }
  }, [columnVisibility])

  const requestDelete = React.useCallback((contact: Contact) => {
    setDeleteTargets([contact])
    setDialogOpen(true)
  }, [])

  const { t, tv, lang } = useI18n()

  const handleQuickStatus = React.useCallback(async (c: Contact, status: "prospect" | "actif" | "inactif") => {
    setData((rows) => rows.map((r) => (r.id === c.id ? { ...r, status } : r)))
    try {
      await setContactStatus({ data: { id: c.id, status } })
    } catch (e) {
      setData((rows) => rows.map((r) => (r.id === c.id ? { ...r, status: c.status } : r)))
      toast.error(errorMessage(e))
    }
  }, [])

  const handleQuickSector = React.useCallback(async (c: Contact, sector: string) => {
    const prev = c.sector
    setData((rows) => rows.map((r) => (r.id === c.id ? { ...r, sector: sector || undefined } : r)))
    try {
      await setContactSector({ data: { id: c.id, sector: sector || null } })
    } catch (e) {
      setData((rows) => rows.map((r) => (r.id === c.id ? { ...r, sector: prev } : r)))
      toast.error(errorMessage(e))
    }
  }, [])

  const columns = React.useMemo(
    () => createContactsColumns(requestDelete, onEdit, { t, tv, lang }, handleQuickStatus, handleQuickSector),
    [requestDelete, onEdit, t, tv, lang, handleQuickStatus, handleQuickSector],
  )

  const table: any = useTable({
    features: features,
    columns,
    data,
    getRowId: (row: any) => row.id,
    autoResetPageIndex: false,
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row: any, _columnId: string, filterValue: any) => {
      const query = String(filterValue).toLowerCase().trim()
      const contact = row.original
      return [
        contact.name,
        contact.company,
        contact.email,
        contact.phone,
        contact.status,
        contact.sector,
      ].some((value: any) => String(value).toLowerCase().includes(query))
    },
    initialState: {
      pagination: {
        pageIndex: 0,
        pageSize: 10,
      },
    },
  })

  const handleSearch = (value: string) => {
    setSearch(value)
    table.setGlobalFilter(value)
    table.setPageIndex(0)
  }

  const statusOptions = React.useMemo(
    () => ['all', 'prospect', 'actif', 'inactif'] as string[],
    [],
  )

  const handleStatusChange = (value: string) => {
    setStatusFilter(value)
    table.getColumn("status")?.setFilterValue(value === "all" ? undefined : value)
    table.setPageIndex(0)
  }

  const sectorOptions = React.useMemo(() => ["all", ...CONTACT_SECTORS] as string[], [])

  const handleSectorChange = (value: string) => {
    setSectorFilter(value)
    table.getColumn("sector")?.setFilterValue(value === "all" ? undefined : value)
    table.setPageIndex(0)
  }

  const selectedRows = table.getSelectedRowModel().rows

  const requestBulkDelete = () => {
    setDeleteTargets(selectedRows.map((row: any) => row.original))
    setDialogOpen(true)
  }

  const confirmDelete = () => {
    setDialogOpen(false)
    setDeleteTargets([])
  }

  React.useEffect(() => {
    const state: any = table.getState?.() || table.state
    const { pageIndex } = state.pagination || {}
    const lastPage = Math.max(table.getPageCount() - 1, 0)
    if (pageIndex !== undefined && pageIndex > lastPage) {
      table.setPageIndex(lastPage)
    }
  }, [data.length, table])

  return {
    table,
    totalCount: data.length,
    selectedCount: selectedRows.length,
    requestBulkDelete,
    search,
    handleSearch,
    status: {
      value: statusFilter,
      options: statusOptions,
      onChange: handleStatusChange,
    },
    sector: {
      value: sectorFilter,
      options: sectorOptions,
      onChange: handleSectorChange,
    },
    dialog: {
      open: dialogOpen,
      onOpenChange: setDialogOpen,
      targets: deleteTargets,
      onConfirm: confirmDelete,
    },
  }
}
