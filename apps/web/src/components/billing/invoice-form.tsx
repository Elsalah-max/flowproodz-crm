import { useMemo, useState } from "react"
import type { FormEvent } from "react"
import { useNavigate } from "@tanstack/react-router"
import { PlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { Field, SelectNative } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { TemplatePicker } from "@/components/billing/billing-ui"
import { useI18n } from "@/i18n"
import { errorMessage, formatMoneyExact } from "@/lib/format"
import { WITHHOLDING_PRESETS, addDays, computeTotals, currencyDecimals, lineNet, localToday, netToPay, withholdingAmount } from "@/lib/invoice-math"
import type { InvoiceTemplate } from "@/lib/invoice-math"
import { saveInvoice, setInvoiceStatus } from "@/server/billing"
import { saveQuote, setQuoteStatus } from "@/server/quotes"
import { saveRecurrence } from "@/server/recurring"
import { RECURRENCE_INTERVALS } from "@/lib/recurring"
import type { RecurrenceMode } from "@/lib/recurring"
import type { BillingSettingsData } from "@/server/billing"

export type FormItem = { description: string; quantity: string; unitPrice: string; taxRate: string }

export type InvoiceFormInitial = {
  id?: string
  number?: string
  companyId: string
  contactId: string
  clientName: string
  clientAddress: string
  clientTaxId: string
  clientEmail: string
  issueDate: string
  dueDate: string
  template: InvoiceTemplate
  applyStamp: boolean
  /** Factures seulement : retenue à la source faite par le client, et son taux (%). */
  applyWithholding?: boolean
  withholdingRate?: string
  /** Factures récurrentes : fréquence (mois), date de fin, délai de paiement, brouillon ou envoi automatique. */
  recurrence?: { intervalMonths: string; endDate: string; termsDays: string; mode: RecurrenceMode }
  notes: string
  items: FormItem[]
}

export type FormKind = "invoice" | "quote" | "recurring"

export function emptyInvoice(settings: BillingSettingsData, kind: FormKind = "invoice"): InvoiceFormInitial {
  const today = localToday()
  return {
    companyId: "",
    contactId: "",
    clientName: "",
    clientAddress: "",
    clientTaxId: "",
    clientEmail: "",
    issueDate: today,
    dueDate: addDays(today, kind === "quote" ? settings.quoteValidityDays : settings.paymentTermsDays),
    template: settings.defaultTemplate as InvoiceTemplate,
    applyStamp: settings.stampAmount > 0,
    notes: "",
    items: [{ description: "", quantity: "1", unitPrice: "", taxRate: String(settings.defaultTaxRate) }],
    ...(kind === "recurring" ? { recurrence: { intervalMonths: "1", endDate: "", termsDays: String(settings.paymentTermsDays), mode: "draft" as const } } : {}),
  }
}

type Props = {
  initial: InvoiceFormInitial
  settings: BillingSettingsData
  currency: string
  companies: { id: string; name: string; address: string | null }[]
  contacts: { id: string; name: string; email?: string | null }[]
  /** Même formulaire pour un devis (« Valable jusqu'au ») et une facture récurrente (fréquence au lieu de l'échéance). */
  kind?: FormKind
}

const toNum = (v: string) => {
  const n = Number(v.replace(",", "."))
  return Number.isFinite(n) ? n : 0
}

export function InvoiceForm({ initial, settings, currency, companies, contacts, kind = "invoice" }: Props) {
  const { t, lang } = useI18n()
  const pct = (r: number) => r.toLocaleString(lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 2 })
  const navigate = useNavigate()
  const [f, setF] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const decimals = currencyDecimals(currency)

  const totals = useMemo(
    () =>
      computeTotals(
        f.items.map((i) => ({ quantity: toNum(i.quantity), unitPrice: toNum(i.unitPrice), taxRate: toNum(i.taxRate) })),
        f.applyStamp ? settings.stampAmount : 0,
        decimals,
      ),
    [f.items, f.applyStamp, settings.stampAmount, decimals],
  )
  const rsOn = kind !== "quote" && !!f.applyWithholding
  const rec = f.recurrence ?? { intervalMonths: "1", endDate: "", termsDays: "30", mode: "draft" as const }
  const setRec = (patch: Partial<typeof rec>) => setF((s) => ({ ...s, recurrence: { ...rec, ...patch } }))
  const rsRate = toNum(f.withholdingRate ?? "")
  const rsAmount = rsOn ? withholdingAmount(totals.subtotal, totals.taxTotal, rsRate, decimals) : 0
  const rsSuggest =
    kind !== "quote" &&
    !f.applyWithholding &&
    settings.withholdingRate > 0 &&
    totals.subtotal + totals.taxTotal > 0 &&
    totals.subtotal + totals.taxTotal >= settings.withholdingThreshold
  const turnOnWithholding = (rate?: number) =>
    setF((s) => ({ ...s, applyWithholding: true, withholdingRate: rate !== undefined ? String(rate) : s.withholdingRate || String(settings.withholdingRate || 1) }))

  const set = <TField extends keyof InvoiceFormInitial>(key: TField, value: InvoiceFormInitial[TField]) => setF((s) => ({ ...s, [key]: value }))
  const setItem = (idx: number, patch: Partial<FormItem>) =>
    setF((s) => ({ ...s, items: s.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) }))

  const pickCompany = (id: string) => {
    const c = companies.find((x) => x.id === id)
    setF((s) => ({
      ...s,
      companyId: id,
      contactId: "",
      clientName: c ? c.name : s.clientName,
      clientAddress: c?.address ?? (c ? "" : s.clientAddress),
    }))
  }
  const pickContact = (id: string) => {
    const c = contacts.find((x) => x.id === id)
    setF((s) => ({ ...s, contactId: id, companyId: "", clientName: c ? c.name : s.clientName, clientEmail: c?.email ?? s.clientEmail }))
  }

  const submit = async (send: boolean) => {
    setError("")
    if (rsOn && !(rsRate > 0 && rsRate < 100)) {
      setError(t("rs.form.rateInvalid"))
      toast.error(t("rs.form.rateInvalid"))
      return
    }
    setBusy(true)
    try {
      const common = {
        id: f.id,
        companyId: f.companyId || null,
        contactId: f.contactId || null,
        clientName: f.clientName,
        clientAddress: f.clientAddress,
        clientTaxId: f.clientTaxId,
        clientEmail: f.clientEmail,
        issueDate: f.issueDate,
        template: f.template,
        applyStamp: f.applyStamp,
        notes: f.notes,
        items: f.items.map((i) => ({ description: i.description, quantity: toNum(i.quantity), unitPrice: toNum(i.unitPrice), taxRate: toNum(i.taxRate) })),
      }
      if (kind === "recurring") {
        const { id } = await saveRecurrence({
          data: {
            ...common,
            today: localToday(),
            withholdingRate: rsOn ? rsRate : 0,
            startDate: f.issueDate,
            intervalMonths: Number(rec.intervalMonths) as 1 | 3 | 6 | 12,
            endDate: rec.endDate || null,
            termsDays: Math.max(0, Math.round(toNum(rec.termsDays))),
            mode: rec.mode,
          },
        })
        toast.ok(t(f.id ? "rec.toast.saved" : "rec.toast.created"))
        await navigate({ to: "/billing/recurring/$recurrenceId", params: { recurrenceId: id } })
        return
      }
      if (kind === "quote") {
        const { id } = await saveQuote({ data: { ...common, validUntil: f.dueDate } })
        if (send) await setQuoteStatus({ data: { id, status: "sent", note: null } })
        toast.ok(t(send ? "quote.toast.sent" : f.id ? "quote.toast.saved" : "quote.toast.created"))
        await navigate({ to: "/billing/quotes/$quoteId", params: { quoteId: id } })
        return
      }
      const { id } = await saveInvoice({
        data: {
          id: f.id,
          companyId: f.companyId || null,
          contactId: f.contactId || null,
          clientName: f.clientName,
          clientAddress: f.clientAddress,
          clientTaxId: f.clientTaxId,
          clientEmail: f.clientEmail,
          issueDate: f.issueDate,
          dueDate: f.dueDate,
          template: f.template,
          applyStamp: f.applyStamp,
          withholdingRate: rsOn ? rsRate : 0,
          notes: f.notes,
          items: f.items.map((i) => ({
            description: i.description,
            quantity: toNum(i.quantity),
            unitPrice: toNum(i.unitPrice),
            taxRate: toNum(i.taxRate),
          })),
        },
      })
      if (send) await setInvoiceStatus({ data: { id, status: "sent" } })
      toast.ok(t(send ? "bill.toast.sent" : f.id ? "bill.toast.saved" : "bill.toast.created"))
      await navigate({ to: "/billing/$invoiceId", params: { invoiceId: id } })
    } catch (e) {
      const msg = errorMessage(e)
      setError(msg)
      toast.error(msg)
    } finally {
      setBusy(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submit(false)
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-6">
      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <h2 className="font-medium">{t("bill.form.client")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("bill.form.pickCompany")} htmlFor="inv-company">
            <SelectNative
              id="inv-company"
              value={f.companyId}
              onChange={pickCompany}
              placeholder={t("bill.form.noneManual")}
              options={companies.map((c) => ({ value: c.id, label: c.name }))}
            />
          </Field>
          <Field label={t("bill.form.pickContact")} htmlFor="inv-contact">
            <SelectNative
              id="inv-contact"
              value={f.contactId}
              onChange={pickContact}
              placeholder={t("bill.form.noneManual")}
              options={contacts.map((c) => ({ value: c.id, label: c.name }))}
            />
          </Field>
          <Field label={t("bill.form.clientName")} htmlFor="inv-name">
            <Input id="inv-name" required value={f.clientName} onChange={(e) => set("clientName", e.target.value)} />
          </Field>
          <Field label={t("bill.form.clientEmail")} htmlFor="inv-email">
            <Input id="inv-email" type="email" value={f.clientEmail} onChange={(e) => set("clientEmail", e.target.value)} />
          </Field>
          <Field label={t("bill.form.clientTaxId")} htmlFor="inv-taxid">
            <Input id="inv-taxid" value={f.clientTaxId} onChange={(e) => set("clientTaxId", e.target.value)} />
          </Field>
          <Field label={t("bill.form.clientAddress")} htmlFor="inv-addr" className="sm:col-span-2">
            <Textarea id="inv-addr" rows={2} value={f.clientAddress} onChange={(e) => set("clientAddress", e.target.value)} />
          </Field>
          {kind !== "recurring" && (
            <>
              <Field label={t("bill.form.issueDate")} htmlFor="inv-issue">
                <Input id="inv-issue" type="date" required value={f.issueDate} onChange={(e) => set("issueDate", e.target.value)} />
              </Field>
              <Field label={kind === "quote" ? t("quote.form.validUntil") : t("bill.form.dueDate")} htmlFor="inv-due">
                <Input id="inv-due" type="date" required value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
              </Field>
            </>
          )}
        </div>
      </section>

      {kind === "recurring" && (
        <section className="grid gap-4 rounded-xl border bg-card p-5" data-testid="rec-settings">
          <div>
            <h2 className="font-medium">{t("rec.form.section")}</h2>
            <p className="text-sm text-muted-foreground">{t("rec.form.sectionHint")}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("rec.form.interval")} htmlFor="rec-interval">
              <SelectNative
                id="rec-interval"
                value={rec.intervalMonths}
                onChange={(v) => setRec({ intervalMonths: v })}
                options={RECURRENCE_INTERVALS.map((m) => ({ value: String(m), label: t(`rec.every.${m}` as "rec.every.1") }))}
              />
            </Field>
            <Field label={f.id ? t("rec.form.next") : t("rec.form.start")} htmlFor="inv-issue">
              <Input id="inv-issue" type="date" required value={f.issueDate} onChange={(e) => set("issueDate", e.target.value)} />
            </Field>
            <Field label={t("rec.form.terms")} htmlFor="rec-terms">
              <Input id="rec-terms" inputMode="numeric" value={rec.termsDays} onChange={(e) => setRec({ termsDays: e.target.value })} />
            </Field>
            <Field label={t("rec.form.end")} htmlFor="rec-end">
              <Input id="rec-end" type="date" min={f.issueDate} value={rec.endDate} onChange={(e) => setRec({ endDate: e.target.value })} />
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">{t("rec.form.mode")}</legend>
            {(["draft", "send"] as const).map((m) => (
              <label key={m} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${rec.mode === m ? "border-primary bg-primary/5" : ""}`}>
                <input type="radio" name="rec-mode" value={m} className="mt-1 size-4 accent-[#FC5F00]" checked={rec.mode === m} onChange={() => setRec({ mode: m })} />
                <span>
                  <span className="block text-sm font-medium">{t(`rec.mode.${m}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`rec.mode.${m}Hint`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </section>
      )}

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <h2 className="font-medium">{t("bill.form.items")}</h2>
        <div className="hidden gap-2 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[1fr_80px_130px_80px_120px_36px]">
          <span>{t("bill.form.description")}</span>
          <span>{t("bill.form.quantity")}</span>
          <span>{t("bill.form.unitPrice")}</span>
          <span>{t("bill.form.tax")}</span>
          <span className="text-right">{t("bill.form.lineTotal")}</span>
          <span />
        </div>
        {f.items.map((it, idx) => (
          <div key={idx} className="grid gap-2 md:grid-cols-[1fr_80px_130px_80px_120px_36px] md:items-center">
            <Input
              aria-label={`${t("bill.form.description")} ${idx + 1}`}
              placeholder={t("bill.form.descPlaceholder")}
              value={it.description}
              onChange={(e) => setItem(idx, { description: e.target.value })}
            />
            <Input
              aria-label={`${t("bill.form.quantity")} ${idx + 1}`}
              inputMode="decimal"
              value={it.quantity}
              onChange={(e) => setItem(idx, { quantity: e.target.value })}
            />
            <Input
              aria-label={`${t("bill.form.unitPrice")} ${idx + 1}`}
              inputMode="decimal"
              placeholder="0"
              value={it.unitPrice}
              onChange={(e) => setItem(idx, { unitPrice: e.target.value })}
            />
            <Input
              aria-label={`${t("bill.form.tax")} ${idx + 1}`}
              inputMode="decimal"
              value={it.taxRate}
              onChange={(e) => setItem(idx, { taxRate: e.target.value })}
            />
            <p className="text-right text-sm font-medium tabular-nums">
              {formatMoneyExact(lineNet({ quantity: toNum(it.quantity), unitPrice: toNum(it.unitPrice), taxRate: 0 }, decimals), currency)}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`${t("bill.form.removeLine")} ${idx + 1}`}
              disabled={f.items.length === 1}
              onClick={() => setF((s) => ({ ...s, items: s.items.filter((_, i) => i !== idx) }))}
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          onClick={() =>
            setF((s) => ({ ...s, items: [...s.items, { description: "", quantity: "1", unitPrice: "", taxRate: String(settings.defaultTaxRate) }] }))
          }
        >
          <PlusIcon /> {t("bill.form.addLine")}
        </Button>

        <div className="ml-auto grid w-full max-w-sm gap-1 text-sm">
          <Row label={t("bill.form.subtotal")} value={formatMoneyExact(totals.subtotal, currency)} />
          <Row label={t("bill.form.taxTotal")} value={formatMoneyExact(totals.taxTotal, currency)} />
          {settings.stampAmount > 0 && (
            <label className="flex items-center justify-between gap-3 py-1">
              <span className="flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-[#FC5F00]" checked={f.applyStamp} onChange={(e) => set("applyStamp", e.target.checked)} />
                {t("bill.form.applyStamp", { amount: formatMoneyExact(settings.stampAmount, currency) })}
              </span>
              <span className="tabular-nums">{formatMoneyExact(totals.stamp, currency)}</span>
            </label>
          )}
          <div className="mt-1 flex items-center justify-between rounded-lg bg-primary px-3 py-2 text-base font-semibold text-primary-foreground">
            <span>{t("bill.form.total")}</span>
            <span className="tabular-nums" data-testid="form-total">
              {formatMoneyExact(totals.total, currency)}
            </span>
          </div>
          {kind !== "quote" && (
            <div className="mt-2 grid gap-2 rounded-lg border p-3" data-testid="form-withholding">
              <label className="flex items-center gap-2 font-medium">
                <input
                  id="inv-rs"
                  type="checkbox"
                  className="size-4 accent-[#FC5F00]"
                  checked={!!f.applyWithholding}
                  onChange={(e) => (e.target.checked ? turnOnWithholding() : set("applyWithholding", false))}
                />
                {t("rs.form.apply")}
              </label>
              {rsSuggest && (
                <p className="text-xs text-muted-foreground" data-testid="rs-suggest">
                  {t("rs.form.hint", { amount: formatMoneyExact(settings.withholdingThreshold, currency) })}{" "}
                  <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => turnOnWithholding(settings.withholdingRate)}>
                    {t("rs.form.suggest", { rate: pct(settings.withholdingRate) })}
                  </button>
                </p>
              )}
              {rsOn && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor="inv-rs-rate" className="text-muted-foreground">
                      {t("rs.form.rate")}
                    </label>
                    <Input
                      id="inv-rs-rate"
                      className="h-8 w-20"
                      inputMode="decimal"
                      value={f.withholdingRate ?? ""}
                      onChange={(e) => set("withholdingRate", e.target.value)}
                    />
                    <div className="flex flex-wrap gap-1" role="group" aria-label={t("rs.form.presets")}>
                      {WITHHOLDING_PRESETS.map((p) => (
                        <Button
                          key={p}
                          type="button"
                          size="xs"
                          variant={rsRate === p ? "default" : "outline"}
                          aria-pressed={rsRate === p}
                          onClick={() => set("withholdingRate", String(p))}
                        >
                          {pct(p)} %
                        </Button>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{t("rs.form.rateHint")}</p>
                  <Row label={t("rs.form.line", { rate: pct(rsRate) })} value={`− ${formatMoneyExact(rsAmount, currency)}`} />
                  <div className="flex items-center justify-between font-semibold">
                    <span>{t("rs.form.net")}</span>
                    <span className="tabular-nums" data-testid="form-net">
                      {formatMoneyExact(netToPay(totals.total, rsAmount, decimals), currency)}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <h2 className="font-medium">{t("bill.form.template")}</h2>
        <TemplatePicker value={f.template} onChange={(tpl) => set("template", tpl)} />
        <Field label={t("bill.form.notes")} htmlFor="inv-notes">
          <Textarea id="inv-notes" rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
      </section>

      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {kind === "recurring" ? (
          <Button type="submit" disabled={busy}>
            {t("rec.form.save")}
          </Button>
        ) : (
          <>
            <Button type="submit" variant="outline" disabled={busy}>
              {t("bill.form.saveDraft")}
            </Button>
            <Button type="button" disabled={busy} onClick={() => void submit(true)}>
              {kind === "quote" ? t("quote.form.saveSend") : t("bill.form.saveSend")}
            </Button>
          </>
        )}
      </div>
    </form>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}
