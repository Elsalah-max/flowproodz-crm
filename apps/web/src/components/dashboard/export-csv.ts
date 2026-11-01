import { toast } from "@/components/toast"
import { errorMessage } from "@/lib/format"
import { listDeals } from "@/server/deals"
import type { useI18n } from "@/i18n"

const esc = (v: string | number | null) => {
  const s = String(v ?? "")
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Télécharge toutes les opportunités au format CSV (compatible Excel). */
export async function exportDealsCsv({ t, tv }: Pick<ReturnType<typeof useI18n>, "t" | "tv">) {
  try {
    const deals = await listDeals({})
    const rows: (string | number | null)[][] = [
      [t("dash.csv.title"), t("dash.csv.company"), t("dash.csv.contact"), t("dash.csv.amount"), t("dash.csv.stage"), t("dash.csv.probability"), t("dash.csv.source"), t("dash.csv.close")],
    ]
    for (const d of deals) {
      rows.push([
        d.name,
        d.companyName,
        d.contactName,
        d.amount,
        tv("stage", d.stage),
        `${d.probability}%`,
        d.source && tv("source", d.source),
        d.expectedCloseAt ? new Date(d.expectedCloseAt).toISOString().slice(0, 10) : null,
      ])
    }
    const csv = "﻿" + rows.map((r) => r.map(esc).join(";")).join("\n")
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    a.download = `${t("dash.csv.file")}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    toast.ok(t("dash.exported"))
  } catch (e) {
    toast.error(errorMessage(e))
  }
}
