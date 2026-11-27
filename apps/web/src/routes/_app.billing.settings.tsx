import { useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { Field, PageHeader, useAction } from "@/components/crm/kit"
import { TemplatePicker } from "@/components/billing/billing-ui"
import { useT } from "@/i18n"
import { formatMoneyExact } from "@/lib/format"
import type { InvoiceTemplate } from "@/lib/invoice-math"
import { getBillingSettings, saveBillingSettings } from "@/server/billing"

export const Route = createFileRoute("/_app/billing/settings")({
  loader: () => getBillingSettings(),
  component: BillingSettingsPage,
})

const toNum = (v: string) => {
  const n = Number(v.replace(",", "."))
  return Number.isFinite(n) ? n : 0
}

function BillingSettingsPage() {
  const s = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  const { run, busy } = useAction()
  const [f, setF] = useState({
    legalName: s.legalName ?? "",
    address: s.address ?? "",
    taxId: s.taxId ?? "",
    phone: s.phone ?? "",
    email: s.email ?? "",
    bankDetails: s.bankDetails ?? "",
    defaultTaxRate: String(s.defaultTaxRate),
    paymentTermsDays: String(s.paymentTermsDays),
    defaultTemplate: s.defaultTemplate as InvoiceTemplate,
    prefix: s.prefix,
    stampAmount: String(s.stampAmount),
    footerNote: s.footerNote ?? "",
    autoRemind: s.autoRemind,
    remindEveryDays: String(s.remindEveryDays),
    remindMax: String(s.remindMax),
    quotePrefix: s.quotePrefix,
    quoteValidityDays: String(s.quoteValidityDays),
    withholdingRate: String(s.withholdingRate),
    withholdingThreshold: String(s.withholdingThreshold),
  })
  const set = (k: Exclude<keyof typeof f, "autoRemind">) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    return run(
      () =>
        saveBillingSettings({
          data: {
            legalName: f.legalName,
            address: f.address,
            taxId: f.taxId,
            phone: f.phone,
            email: f.email,
            bankDetails: f.bankDetails,
            defaultTaxRate: toNum(f.defaultTaxRate),
            paymentTermsDays: Math.round(toNum(f.paymentTermsDays)),
            defaultTemplate: f.defaultTemplate,
            prefix: f.prefix,
            stampAmount: toNum(f.stampAmount),
            footerNote: f.footerNote,
            autoRemind: f.autoRemind,
            remindEveryDays: Math.max(1, Math.round(toNum(f.remindEveryDays))),
            remindMax: Math.max(1, Math.round(toNum(f.remindMax))),
            quotePrefix: f.quotePrefix,
            quoteValidityDays: Math.max(1, Math.round(toNum(f.quoteValidityDays))),
            withholdingRate: Math.min(99, Math.max(0, toNum(f.withholdingRate))),
            withholdingThreshold: Math.max(0, toNum(f.withholdingThreshold)),
          },
        }),
      t("bill.toast.settingsSaved"),
    )
  }

  const isOwner = session.role === "owner"

  return (
    <form onSubmit={submit} className="grid max-w-4xl gap-5">
      <PageHeader title={t("bill.set.title")} description={t("bill.set.subtitle")} />
      {!isOwner && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground" data-testid="billing-settings-readonly">
          {t("bill.set.ownerOnly")}
        </p>
      )}
      <fieldset disabled={!isOwner} className="contents">

      <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2">
        <h2 className="font-medium sm:col-span-2">{t("bill.set.issuer")}</h2>
        <Field label={t("bill.set.legalName")} htmlFor="bs-name">
          <Input id="bs-name" value={f.legalName} onChange={set("legalName")} />
        </Field>
        <Field label={t("bill.set.taxId")} htmlFor="bs-taxid">
          <Input id="bs-taxid" value={f.taxId} onChange={set("taxId")} />
        </Field>
        <Field label={t("bill.set.address")} htmlFor="bs-addr" className="sm:col-span-2">
          <Textarea id="bs-addr" rows={2} value={f.address} onChange={set("address")} />
        </Field>
        <Field label={t("bill.set.phone")} htmlFor="bs-phone">
          <Input id="bs-phone" type="tel" value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label={t("bill.set.email")} htmlFor="bs-email">
          <Input id="bs-email" type="email" value={f.email} onChange={set("email")} />
        </Field>
        <Field label={t("bill.set.bank")} htmlFor="bs-bank" className="sm:col-span-2">
          <Textarea id="bs-bank" rows={2} value={f.bankDetails} onChange={set("bankDetails")} />
        </Field>
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2">
        <h2 className="font-medium sm:col-span-2">{t("bill.set.defaults")}</h2>
        <Field label={t("bill.set.taxRate")} htmlFor="bs-tax">
          <Input id="bs-tax" inputMode="decimal" value={f.defaultTaxRate} onChange={set("defaultTaxRate")} />
        </Field>
        <Field label={t("bill.set.terms")} htmlFor="bs-terms">
          <Input id="bs-terms" inputMode="numeric" value={f.paymentTermsDays} onChange={set("paymentTermsDays")} />
        </Field>
        <Field label={t("bill.set.prefix")} htmlFor="bs-prefix">
          <Input id="bs-prefix" value={f.prefix} onChange={set("prefix")} />
          <p className="text-xs text-muted-foreground">{t("bill.set.prefixHint", { example: `${f.prefix.toUpperCase() || "FAC"}-${new Date().getFullYear()}-0001` })}</p>
        </Field>
        <Field label={`${t("bill.set.stamp")} (${formatMoneyExact(toNum(f.stampAmount), session.currency)})`} htmlFor="bs-stamp">
          <Input id="bs-stamp" inputMode="decimal" value={f.stampAmount} onChange={set("stampAmount")} />
          <p className="text-xs text-muted-foreground">{t("bill.set.stampHint")}</p>
        </Field>
        <Field label={t("bill.set.footer")} htmlFor="bs-footer" className="sm:col-span-2">
          <Input id="bs-footer" value={f.footerNote} onChange={set("footerNote")} />
        </Field>
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2">
        <h2 className="font-medium sm:col-span-2">{t("bill.set.quotes")}</h2>
        <Field label={t("bill.set.quotePrefix")} htmlFor="bs-qprefix">
          <Input id="bs-qprefix" value={f.quotePrefix} onChange={set("quotePrefix")} />
          <p className="text-xs text-muted-foreground">{t("bill.set.prefixHint", { example: `${f.quotePrefix.toUpperCase() || "DEV"}-${new Date().getFullYear()}-0001` })}</p>
        </Field>
        <Field label={t("bill.set.quoteValidity")} htmlFor="bs-qvalid">
          <Input id="bs-qvalid" type="number" min={1} max={365} value={f.quoteValidityDays} onChange={set("quoteValidityDays")} />
        </Field>
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2" aria-labelledby="bs-rs-title">
        <div className="sm:col-span-2">
          <h2 id="bs-rs-title" className="font-medium">{t("rs.set.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("rs.set.hint")}</p>
        </div>
        <Field label={t("rs.set.rate")} htmlFor="bs-rsrate">
          <Input id="bs-rsrate" inputMode="decimal" value={f.withholdingRate} onChange={set("withholdingRate")} />
        </Field>
        <Field label={`${t("rs.set.threshold")} (${formatMoneyExact(toNum(f.withholdingThreshold), session.currency)})`} htmlFor="bs-rsmin">
          <Input id="bs-rsmin" inputMode="decimal" value={f.withholdingThreshold} onChange={set("withholdingThreshold")} />
        </Field>
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2" aria-labelledby="bs-remind-title">
        <div className="sm:col-span-2">
          <h2 id="bs-remind-title" className="font-medium">{t("bill.remind.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("bill.remind.hint")}</p>
        </div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            id="bs-autoremind"
            className="mt-0.5 size-4 accent-primary"
            checked={f.autoRemind}
            onChange={(e) => setF((x) => ({ ...x, autoRemind: e.target.checked }))}
          />
          <span>{t("bill.remind.enable")}</span>
        </label>
        <Field label={t("bill.remind.every")} htmlFor="bs-every">
          <Input id="bs-every" type="number" min={1} max={90} disabled={!f.autoRemind} value={f.remindEveryDays} onChange={set("remindEveryDays")} />
        </Field>
        <Field label={t("bill.remind.max")} htmlFor="bs-max">
          <Input id="bs-max" type="number" min={1} max={10} disabled={!f.autoRemind} value={f.remindMax} onChange={set("remindMax")} />
        </Field>
        <p className="text-xs text-muted-foreground sm:col-span-2" data-testid="remind-example">
          {t("bill.remind.example", { n: Math.max(1, Math.round(toNum(f.remindEveryDays))), max: Math.max(1, Math.round(toNum(f.remindMax))) })}
        </p>
        {f.autoRemind && !s.emailReady && (
          <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 sm:col-span-2">
            {t("bill.remind.noMail")}{" "}
            <Link to="/integrations" className="font-medium underline">{t("bill.remind.noMailLink")}</Link>
          </p>
        )}
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-5">
        <div>
          <h2 className="font-medium">{t("bill.set.templates")}</h2>
          <p className="text-sm text-muted-foreground">{t("bill.set.templatesHint")}</p>
        </div>
        <TemplatePicker value={f.defaultTemplate} onChange={(tpl) => setF((x) => ({ ...x, defaultTemplate: tpl }))} />
      </section>

      {isOwner && (
        <div>
          <Button type="submit" disabled={busy}>
            {t("common.save")}
          </Button>
        </div>
      )}
      </fieldset>
    </form>
  )
}
