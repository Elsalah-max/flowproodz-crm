import { toast } from "@/components/toast"
import { errorMessage } from "@/lib/format"
import { listDeals } from "@/server/deals"

const esc = (v: string | number | null) => {
  const s = String(v ?? "")
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Télécharge toutes les opportunités au format CSV (compatible Excel). */
export async function exportDealsCsv() {
  try {
    const deals = await listDeals({})
    const rows: (string | number | null)[][] = [
      ["Titre", "Entreprise", "Contact", "Montant", "Étape", "Probabilité", "Source", "Clôture prévue"],
    ]
    for (const d of deals) {
      rows.push([
        d.name,
        d.companyName,
        d.contactName,
        d.amount,
        d.stage,
        `${d.probability}%`,
        d.source,
        d.expectedCloseAt ? new Date(d.expectedCloseAt).toISOString().slice(0, 10) : null,
      ])
    }
    const csv = "﻿" + rows.map((r) => r.map(esc).join(";")).join("\n")
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    a.download = `opportunites-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    toast.ok("Export téléchargé")
  } catch (e) {
    toast.error(errorMessage(e))
  }
}
