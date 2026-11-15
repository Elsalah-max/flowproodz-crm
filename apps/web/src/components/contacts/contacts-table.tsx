'use client'

import { flexRender } from "@tanstack/react-table"

import { Button } from "@workspace/ui/components/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"

import { useT } from "@/i18n"
import type { ContactsTableInstance } from "./use-contacts-table"

type ContactsTableProps = {
  table: ContactsTableInstance
  totalCount: number
}

export function ContactsTable({
  table,
  totalCount,
}: ContactsTableProps) {
  const t = useT()
  const selectedCount = (table.getSelectedRowModel()).rows.length
  const state: any = (table).getState?.() || (table).state
  const pageSize = state?.pagination?.pageSize || 10
  const pageIndex = state?.pagination?.pageIndex || 0

  return (
    <div className="overflow-hidden rounded-xl border">
      <Table>
        <TableHeader>
          {(table.getHeaderGroups() as any[]).map((headerGroup: any) => (
            <TableRow key={headerGroup.id} className="hover:bg-transparent">
              {(headerGroup.headers as any[]).map((header: any) => (
                <TableHead
                  key={header.id}
                  className={
                    header.id === "select" || header.id === "actions"
                      ? "w-10"
                      : header.column.columnDef.meta?.className
                  }
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>

        <TableBody>
          {(table.getRowModel()).rows.length > 0 ? (
            (table.getRowModel()).rows.map((row: any) => (
              <TableRow key={row.id}>
                {(row.getVisibleCells() as any[]).map((cell: any) => (
                  <TableCell key={cell.id} className={cell.column.columnDef.meta?.className}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={table.getVisibleLeafColumns().length} className="h-24 text-center">
                {t("common.noResults")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <div className="flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <p className="hidden text-sm text-muted-foreground sm:block">
          {t("common.selectedRows", { count: selectedCount, total: totalCount })}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-2">
            <p className="hidden text-sm text-muted-foreground sm:block">{t("common.rowsPerPage")}</p>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                table.setPageSize(Number(value))
              }}
            >
              <SelectTrigger className="h-8 w-[70px]">
                <SelectValue placeholder={String(pageSize)} />
              </SelectTrigger>
              <SelectContent side="top">
                {[10, 20, 30, 40, 50].map((ps) => (
                  <SelectItem key={ps} value={String(ps)}>
                    {ps}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <p className="whitespace-nowrap text-sm text-muted-foreground">
            {t("common.pageOf", { page: pageIndex + 1, total: table.getPageCount() })}
          </p>

          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              {t("common.previous")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
            >
              {t("common.next")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
