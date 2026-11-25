import { PlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { useI18n } from "@/i18n"
import type { GridOption, PriceGrid } from "@/lib/price-grid"

const num = (v: string) => (v === "" ? 0 : Number(v))
const blank = (type: GridOption["type"]): GridOption =>
  type === "toggle"
    ? { type: "toggle", key: "", label: "", question: "", price: 0 }
    : type === "choice"
      ? { type: "choice", key: "", label: "", question: "", choices: [{ key: "", label: "", price: 0 }, { key: "", label: "", price: 0 }] }
      : { type: "quantity", key: "", label: "", question: "", included: 1, unitPrice: 0, max: 20 }

/** Grille de prix d'une offre : prix de base, puis des options qui ajoutent un montant. Le LOGICIEL calcule le devis à partir des réponses du client. */
export function PriceGridEditor({ grid, onChange }: { grid: PriceGrid | undefined; onChange: (g: PriceGrid | undefined) => void }) {
  const { t } = useI18n()
  if (!grid)
    return (
      <div className="sm:col-span-3">
        <Button type="button" variant="outline" size="sm" onClick={() => onChange({ base: 0, baseLabel: "", options: [] })} data-testid="agent-grid-add">
          <PlusIcon /> {t("agrid.enable")}
        </Button>
        <p className="mt-1 text-xs text-muted-foreground">{t("agrid.hint")}</p>
      </div>
    )
  const setOpt = (i: number, patch: Partial<GridOption>) => onChange({ ...grid, options: grid.options.map((o, j) => (j === i ? ({ ...o, ...patch } as GridOption) : o)) })
  return (
    <div className="grid gap-3 rounded-md border border-primary/30 bg-primary/5 p-3 sm:col-span-3" data-testid="agent-grid">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{t("agrid.title")}</p>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>
          <Trash2Icon /> {t("agrid.remove")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("agrid.explain")}</p>
      <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t("agrid.base")}
          <Input type="number" min={0} step="any" value={grid.base} onChange={(e) => onChange({ ...grid, base: num(e.target.value) })} data-testid="agent-grid-base" />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          {t("agrid.baseLabel")}
          <Input maxLength={160} placeholder={t("agrid.baseLabelPh")} value={grid.baseLabel} onChange={(e) => onChange({ ...grid, baseLabel: e.target.value })} />
        </label>
      </div>

      {grid.options.map((o, i) => (
        <div key={i} className="grid gap-2 rounded-md border bg-background p-3" data-testid="agent-grid-option">
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <Input maxLength={80} placeholder={t("agrid.optLabelPh")} value={o.label} onChange={(e) => setOpt(i, { label: e.target.value })} aria-label={`${t("agrid.optLabel")} ${i + 1}`} />
            <Input maxLength={200} placeholder={t("agrid.questionPh")} value={o.question} onChange={(e) => setOpt(i, { question: e.target.value })} aria-label={`${t("agrid.question")} ${i + 1}`} />
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("agrid.removeOpt")} onClick={() => onChange({ ...grid, options: grid.options.filter((_, j) => j !== i) })}>
              <Trash2Icon />
            </Button>
          </div>
          {o.type === "toggle" && (
            <label className="grid max-w-48 gap-1 text-xs text-muted-foreground">
              {t("agrid.togglePrice")}
              <Input type="number" min={0} step="any" value={o.price} onChange={(e) => setOpt(i, { price: num(e.target.value) })} />
            </label>
          )}
          {o.type === "quantity" && (
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="grid gap-1 text-xs text-muted-foreground">
                {t("agrid.included")}
                <Input type="number" min={0} value={o.included} onChange={(e) => setOpt(i, { included: Math.round(num(e.target.value)) })} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                {t("agrid.unitPrice")}
                <Input type="number" min={0} step="any" value={o.unitPrice} onChange={(e) => setOpt(i, { unitPrice: num(e.target.value) })} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                {t("agrid.max")}
                <Input type="number" min={1} value={o.max} onChange={(e) => setOpt(i, { max: Math.round(num(e.target.value)) })} />
              </label>
            </div>
          )}
          {o.type === "choice" && (
            <div className="grid gap-1">
              <p className="text-xs text-muted-foreground">{t("agrid.choices")}</p>
              {o.choices.map((c, k) => (
                <div key={k} className="grid grid-cols-[1fr_120px_auto] gap-2">
                  <Input maxLength={60} placeholder={t("agrid.choiceLabelPh")} value={c.label} onChange={(e) => setOpt(i, { choices: o.choices.map((x, m) => (m === k ? { ...x, label: e.target.value } : x)) } as Partial<GridOption>)} />
                  <Input type="number" min={0} step="any" value={c.price} onChange={(e) => setOpt(i, { choices: o.choices.map((x, m) => (m === k ? { ...x, price: num(e.target.value) } : x)) } as Partial<GridOption>)} aria-label={t("agrid.choicePrice")} />
                  <Button type="button" variant="ghost" size="icon-sm" disabled={o.choices.length <= 2} aria-label={t("agrid.removeChoice")} onClick={() => setOpt(i, { choices: o.choices.filter((_, m) => m !== k) } as Partial<GridOption>)}>
                    <Trash2Icon />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setOpt(i, { choices: [...o.choices, { key: "", label: "", price: 0 }] } as Partial<GridOption>)}>
                <PlusIcon /> {t("agrid.addChoice")}
              </Button>
            </div>
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {(["quantity", "toggle", "choice"] as const).map((type) => (
          <Button key={type} type="button" variant="outline" size="sm" onClick={() => onChange({ ...grid, options: [...grid.options, blank(type)] })} data-testid={`agent-grid-add-${type}`}>
            <PlusIcon /> {t(`agrid.add.${type}`)}
          </Button>
        ))}
      </div>
    </div>
  )
}
