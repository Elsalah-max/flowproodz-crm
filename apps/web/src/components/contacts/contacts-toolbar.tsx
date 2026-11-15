"use client"

import { Columns3Icon, SearchIcon, Trash2Icon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { SECTORS, SECTOR_LABELS } from "@/lib/agent-profile"
import { TOGGLEABLE_COLUMNS } from "./contacts-columns"
import type { ContactsTableInstance } from "./use-contacts-table"

type ContactsToolbarProps = {
  search: string
  onSearchChange: (value: string) => void
  status: string
  onStatusChange: (value: string) => void
  sector: string
  onSectorChange: (value: string) => void
  selectedCount: number
  onBulkDelete: () => void
  table: ContactsTableInstance
}

export function ContactsToolbar({
  search,
  onSearchChange,
  status,
  onStatusChange,
  sector,
  onSectorChange,
  selectedCount,
  onBulkDelete,
  table,
}: ContactsToolbarProps) {
  const { t, lang } = useI18n()
  const sectorLabel = (s: string) => SECTOR_LABELS[s as keyof typeof SECTOR_LABELS]?.[lang === "en" ? "en" : "fr"] ?? s
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <SearchIcon className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />

          <Input
            aria-label={t("contacts.search")}
            placeholder={t("contacts.search")}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select
            value={status}
            onValueChange={(value) => onStatusChange(value ?? "all")}
            >
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue placeholder={t("contacts.filterStatus")}>
              {(v: string) => t(`contacts.filter.${v || "all"}` as TKey)}
            </SelectValue>
          </SelectTrigger>

          <SelectContent>
            <SelectItem value="all">{t("contacts.filter.all")}</SelectItem>
            <SelectItem value="prospect">{t("contacts.filter.prospect")}</SelectItem>
            <SelectItem value="actif">{t("contacts.filter.actif")}</SelectItem>
            <SelectItem value="inactif">{t("contacts.filter.inactif")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={sector} onValueChange={(value) => onSectorChange(value ?? "all")}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder={t("contacts.filterSector")}>
              {(v: string) => (v === "all" || !v ? t("contacts.filterSector") : sectorLabel(v))}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("contacts.filterSector")}</SelectItem>
            {SECTORS.map((s) => (
              <SelectItem key={s} value={s}>
                {sectorLabel(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="gap-1.5" />}>
            <Columns3Icon className="size-4" />
            {t("contacts.customizeColumns")}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {TOGGLEABLE_COLUMNS.map((id) => {
              const column = table.getColumn(id)
              if (!column) return null
              const key = (id === "lastContacted" ? "contacts.col.last" : `contacts.col.${id}`) as TKey
              return (
                <DropdownMenuCheckboxItem key={id} checked={column.getIsVisible()} onCheckedChange={(v: boolean) => column.toggleVisibility(!!v)}>
                  {t(key)}
                </DropdownMenuCheckboxItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {selectedCount > 0 && (
        <Button
          variant="destructive"
          size="sm"
          onClick={onBulkDelete}
          className="gap-1.5"
        >
          <Trash2Icon className="size-4" />
          {t("contacts.archiveCount", { count: selectedCount })}
        </Button>
      )}
    </div>
  )
}