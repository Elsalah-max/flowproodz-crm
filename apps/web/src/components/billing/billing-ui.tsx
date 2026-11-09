import { CheckCircle2Icon } from "lucide-react"
import { Pill } from "@/components/crm/kit"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { INVOICE_TEMPLATES } from "@/lib/invoice-math"
import type { InvoiceStatus, InvoiceTemplate } from "@/lib/invoice-math"
import type { QuoteStatus } from "@/lib/quotes"

const TONE: Record<InvoiceStatus, "neutral" | "blue" | "green" | "amber" | "red" | "violet"> = {
  draft: "neutral",
  sent: "blue",
  partial: "amber",
  paid: "green",
  overdue: "red",
  void: "neutral",
}

export function StatusPill({ status }: { status: InvoiceStatus }) {
  const t = useT()
  return <Pill tone={TONE[status]}>{t(`bill.status.${status}` as TKey)}</Pill>
}

const QUOTE_TONE: Record<QuoteStatus, "neutral" | "blue" | "green" | "amber" | "red" | "violet"> = {
  draft: "neutral",
  sent: "blue",
  accepted: "green",
  declined: "red",
  expired: "amber",
}

export function QuoteStatusPill({ status }: { status: QuoteStatus }) {
  const t = useT()
  return <Pill tone={QUOTE_TONE[status]}>{t(`quote.status.${status}` as TKey)}</Pill>
}

/** Mini-aperçu de chaque modèle, pour le choix visuel. */
function Thumbnail({ template }: { template: InvoiceTemplate }) {
  if (template === "moderne") {
    return (
      <div className="h-24 w-full overflow-hidden rounded-md border bg-white">
        <div className="h-5 bg-[#FC5F00]" />
        <div className="space-y-1 p-2">
          <div className="h-1.5 w-1/3 rounded bg-[#17212B]/70" />
          <div className="h-1 w-1/2 rounded bg-[#6B7B86]/40" />
          <div className="mt-2 h-1.5 rounded bg-[#F6F4F1]" />
          <div className="h-1.5 rounded bg-white" />
          <div className="h-1.5 rounded bg-[#F6F4F1]" />
        </div>
      </div>
    )
  }
  if (template === "minimal") {
    return (
      <div className="h-24 w-full overflow-hidden rounded-md border bg-white p-2">
        <div className="h-1.5 w-1/4 rounded bg-black" />
        <div className="mt-1 h-px w-full bg-black" />
        <div className="mt-2 space-y-1">
          <div className="h-1 w-3/4 rounded bg-black/20" />
          <div className="h-1 w-2/3 rounded bg-black/20" />
          <div className="h-1 w-1/2 rounded bg-black/20" />
        </div>
      </div>
    )
  }
  return (
    <div className="h-24 w-full overflow-hidden rounded-md border bg-white">
      <div className="flex h-6 items-center justify-between bg-[#17212B] px-2">
        <div className="h-1.5 w-1/4 rounded bg-white/80" />
        <div className="h-1.5 w-1/5 rounded bg-[#FC5F00]" />
      </div>
      <div className="space-y-1 p-2">
        <div className="h-1 w-1/2 rounded bg-[#6B7B86]/40" />
        <div className="h-1 w-3/4 rounded bg-[#6B7B86]/30" />
        <div className="h-1 w-2/3 rounded bg-[#6B7B86]/30" />
      </div>
    </div>
  )
}

export function TemplatePicker({ value, onChange }: { value: string; onChange: (t: InvoiceTemplate) => void }) {
  const t = useT()
  return (
    <div role="radiogroup" aria-label={t("bill.form.template")} className="grid gap-3 sm:grid-cols-3">
      {INVOICE_TEMPLATES.map((tpl) => {
        const active = value === tpl
        return (
          <button
            key={tpl}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(tpl)}
            className={`relative grid gap-2 rounded-xl border p-3 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
              active ? "border-primary ring-2 ring-primary/30" : ""
            }`}
          >
            <Thumbnail template={tpl} />
            <div>
              <p className="flex items-center gap-1.5 text-sm font-medium">
                {t(`bill.tpl.${tpl}` as TKey)}
                {active && <CheckCircle2Icon className="size-4 text-primary" />}
              </p>
              <p className="text-xs text-muted-foreground">{t(`bill.tpl.${tpl}Desc` as TKey)}</p>
            </div>
          </button>
        )
      })}
    </div>
  )
}
