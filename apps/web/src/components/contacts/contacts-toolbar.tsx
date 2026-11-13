"use client"

import { SearchIcon, Trash2Icon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { SECTORS, SECTOR_LABELS } from "@/lib/agent-profile"

type ContactsToolbarProps = {
  search: string
  onSearchChange: (value: string) => void
  status: string
  onStatusChange: (value: string) => void
  sector: string
  onSectorChange: (value: string) => void
  selectedCount: number
  onBulkDelete: () => void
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