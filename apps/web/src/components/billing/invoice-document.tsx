import { useI18n } from "@/i18n"
import { formatDate, formatMoneyExact } from "@/lib/format"
import { currencyDecimals, lineNet, taxBreakdown } from "@/lib/invoice-math"
import type { InvoiceStatus } from "@/lib/invoice-math"
import type { BillingSettingsData } from "@/server/billing"

export type DocInvoice = {
  number: string
  status: InvoiceStatus
  clientName: string
  clientAddress: string | null
  clientTaxId: string | null
  issueDate: string
  dueDate: string
  template: string
  currency: string
  subtotal: number
  taxTotal: number
  stamp: number
  total: number
  /** Retenue à la source faite par le client (factures) : le client verse « net à payer ». */
  withholding?: number
  withholdingRate?: number
  netToPay?: number
  notes: string | null
  paid: number
  balance: number
}
export type DocItem = { id: string; description: string; quantity: number; unitPrice: number; taxRate: number }

type Props = {
  invoice: Omit<DocInvoice, "status"> & { status: string }
  items: DocItem[]
  issuer: BillingSettingsData | null
  template?: string
  /** Devis : titre « DEVIS », « Valable jusqu'au », et la réponse du client si elle existe. */
  kind?: "invoice" | "quote"
  decision?: { status: "accepted" | "declined"; by: string | null; at: Date | string | null } | null
}

const NUIT = "#17212B"
const ORANGE = "#FC5F00"

/**
 * Document de facture imprimable. Les couleurs sont fixes (indépendantes du thème clair/sombre)
 * pour que l'impression et le PDF soient identiques à l'écran.
 */
export function InvoiceDocument({ invoice, items, issuer, template, kind = "invoice", decision }: Props) {
  const { t, lang } = useI18n()
  const quote = kind === "quote"
  const title = quote ? t("quote.doc.title") : t("bill.doc.invoice")
  const tpl = template ?? invoice.template
  const cur = invoice.currency
  const m = (v: number) => formatMoneyExact(v, cur)
  const decimals = currencyDecimals(cur)
  const vat = taxBreakdown(items, decimals)
  const hasTax = items.some((i) => i.taxRate > 0)

  const issuerBlock = (
    <div className="text-sm leading-5">
      <p className="text-base font-semibold">{issuer?.legalName || "—"}</p>
      {issuer?.address && <p className="whitespace-pre-line">{issuer.address}</p>}
      {issuer?.taxId && (
        <p>
          {t("bill.doc.taxId")} : {issuer.taxId}
        </p>
      )}
      {(issuer?.phone || issuer?.email) && <p>{[issuer?.phone, issuer?.email].filter(Boolean).join(" · ")}</p>}
    </div>
  )

  const clientBlock = (
    <div className="text-sm leading-5">
      <p className="text-xs font-semibold tracking-wide uppercase opacity-60">{quote ? t("quote.doc.for") : t("bill.doc.billedTo")}</p>
      <p className="mt-1 text-base font-semibold">{invoice.clientName}</p>
      {invoice.clientAddress && <p className="whitespace-pre-line">{invoice.clientAddress}</p>}
      {invoice.clientTaxId && (
        <p>
          {t("bill.doc.taxId")} : {invoice.clientTaxId}
        </p>
      )}
    </div>
  )

  const meta = (
    <div className="text-sm leading-6">
      <p>
        <span className="opacity-60">{t("bill.doc.number")}</span> <strong>{invoice.number}</strong>
      </p>
      <p>
        <span className="opacity-60">{t("bill.doc.issuedOn")}</span> {formatDate(invoice.issueDate)}
      </p>
      <p>
        <span className="opacity-60">{quote ? t("quote.doc.validUntil") : t("bill.doc.dueOn")}</span> {formatDate(invoice.dueDate)}
      </p>
    </div>
  )

  const head = tpl === "minimal" ? "border-b border-black" : tpl === "moderne" ? "" : ""
  const th = "px-3 py-2 text-left text-xs font-semibold tracking-wide uppercase"

  // Sur téléphone, le tableau défile horizontalement au lieu de couper les colonnes.
  const table = (
    <div className="overflow-x-auto" data-testid="doc-lines">
      <table className="w-full min-w-[520px] text-sm print:min-w-0">
      <thead>
        <tr
          className={
            tpl === "classique" ? "bg-[#F6F4F1]" : tpl === "moderne" ? "bg-[#17212B] text-white" : "border-y border-black"
          }
        >
          <th className={th}>{t("bill.form.description")}</th>
          <th className={`${th} text-right`}>{t("bill.form.quantity")}</th>
          <th className={`${th} text-right`}>{t("bill.form.unitPrice")}</th>
          {hasTax && <th className={`${th} text-right`}>{t("bill.form.tax")}</th>}
          <th className={`${th} text-right`}>{t("bill.form.lineTotal")}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i, idx) => (
          <tr
            key={i.id}
            className={
              tpl === "moderne" ? (idx % 2 ? "bg-white" : "bg-[#F6F4F1]") : tpl === "minimal" ? "border-b border-black/15" : "border-b border-[#DCDFE1]"
            }
          >
            <td className="px-3 py-2 align-top">{i.description}</td>
            <td className="px-3 py-2 text-right align-top tabular-nums">{i.quantity}</td>
            <td className="px-3 py-2 text-right align-top tabular-nums">{m(i.unitPrice)}</td>
            {hasTax && <td className="px-3 py-2 text-right align-top tabular-nums">{i.taxRate} %</td>}
            <td className="px-3 py-2 text-right align-top tabular-nums">{m(lineNet(i, decimals))}</td>
          </tr>
        ))}
      </tbody>
      </table>
    </div>
  )

  const row = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 py-1 text-sm ${strong ? "text-base font-semibold" : ""}`}>
      <span className={strong ? "" : "opacity-70"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )

  const totals = (
    <div className="ml-auto w-full max-w-xs">
      {row(t("bill.form.subtotal"), m(invoice.subtotal))}
      {hasTax && row(t("bill.form.taxTotal"), m(invoice.taxTotal))}
      {invoice.stamp > 0 && row(t("bill.form.stamp"), m(invoice.stamp))}
      <div
        className={`mt-1 rounded-md px-3 py-2 ${
          tpl === "moderne" ? "text-[#17212B]" : tpl === "minimal" ? "border-y-2 border-black" : "bg-[#17212B] text-white"
        }`}
        style={tpl === "moderne" ? { backgroundColor: ORANGE } : undefined}
      >
        {row(t("bill.form.total"), m(invoice.total), true)}
      </div>
      {!quote && (invoice.withholding ?? 0) > 0 && (
        <div className="mt-2" data-testid="doc-withholding">
          {row(
            t("rs.form.line", { rate: (invoice.withholdingRate ?? 0).toLocaleString(lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 2 }) }),
            `− ${m(invoice.withholding ?? 0)}`,
          )}
          {row(t("rs.form.net"), m(invoice.netToPay ?? invoice.total - (invoice.withholding ?? 0)), true)}
        </div>
      )}
      {!quote && invoice.paid > 0 && (
        <div className="mt-2">
          {row(t("bill.doc.paid"), m(invoice.paid))}
          {row(t("bill.doc.amountDue"), m(invoice.balance), true)}
        </div>
      )}
    </div>
  )

  const footer = (
    <div className="mt-8 grid gap-4 border-t pt-4 text-xs leading-5 sm:grid-cols-2" style={{ borderColor: "#DCDFE1" }}>
      <div>
        {vat.length > 0 &&
          vat.map((v) => (
            <p key={v.rate}>
              {t("bill.doc.vatBreakdown", { rate: v.rate })} : {t("bill.doc.base")} {m(v.base)} → {m(v.tax)}
            </p>
          ))}
        {invoice.notes && <p className="mt-2 whitespace-pre-line">{invoice.notes}</p>}
      </div>
      <div className="sm:text-right">
        {issuer?.bankDetails && (
          <p>
            <strong>{t("bill.doc.bank")}</strong>
            <br />
            <span className="whitespace-pre-line">{issuer.bankDetails}</span>
          </p>
        )}
        {issuer?.footerNote && <p className="mt-2 opacity-70">{issuer.footerNote}</p>}
      </div>
      {quote && (
        <div className="sm:col-span-2" data-testid="quote-signature">
          {decision ? (
            <p className={`rounded-md border px-3 py-2 text-sm font-medium ${decision.status === "accepted" ? "border-emerald-600 text-emerald-700" : "border-red-600 text-red-700"}`}>
              {t(decision.status === "accepted" ? "quote.doc.acceptedBy" : "quote.doc.declinedBy", {
                name: decision.by ?? "—",
                date: decision.at ? formatDate(new Date(decision.at).toISOString().slice(0, 10)) : "—",
              })}
            </p>
          ) : (
            <p className="opacity-70">{t("quote.doc.signHint")}</p>
          )}
        </div>
      )}
    </div>
  )

  if (tpl === "moderne") {
    return (
      <div id="invoice-print" className="overflow-hidden rounded-xl border bg-white text-[#17212B] shadow-sm">
        <div className="flex items-end justify-between px-8 py-6" style={{ backgroundColor: ORANGE }}>
          <h2 className="text-3xl font-bold tracking-tight">{title}</h2>
          <p className="text-lg font-semibold">{invoice.number}</p>
        </div>
        <div className="p-8">
          <div className="grid gap-6 sm:grid-cols-3">
            <div>{issuerBlock}</div>
            <div className="rounded-lg bg-[#F6F4F1] p-4">{clientBlock}</div>
            <div className="rounded-lg bg-[#F6F4F1] p-4">{meta}</div>
          </div>
          <div className="mt-8 overflow-hidden rounded-lg border" style={{ borderColor: "#DCDFE1" }}>
            {table}
          </div>
          <div className="mt-6">{totals}</div>
          {footer}
        </div>
      </div>
    )
  }

  if (tpl === "minimal") {
    return (
      <div id="invoice-print" className="rounded-xl border bg-white p-8 text-black shadow-sm">
        <div className={`flex items-start justify-between pb-4 ${head}`}>
          <h2 className="text-2xl font-light tracking-[0.3em]">{title}</h2>
          {meta}
        </div>
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          {issuerBlock}
          {clientBlock}
        </div>
        <div className="mt-8">{table}</div>
        <div className="mt-6">{totals}</div>
        {footer}
      </div>
    )
  }

  return (
    <div id="invoice-print" className="overflow-hidden rounded-xl border bg-white text-[#17212B] shadow-sm">
      <div className="flex items-start justify-between px-8 py-6 text-white" style={{ backgroundColor: NUIT }}>
        <div className="[&_*]:text-white">{issuerBlock}</div>
        <div className="text-right">
          <h2 className="text-3xl font-bold tracking-tight" style={{ color: ORANGE }}>
            {title}
          </h2>
          <p className="mt-1 text-sm">{invoice.number}</p>
        </div>
      </div>
      <div className="p-8">
        <div className="grid gap-6 sm:grid-cols-2">
          {clientBlock}
          <div className="sm:text-right">{meta}</div>
        </div>
        <div className="mt-8">{table}</div>
        <div className="mt-6">{totals}</div>
        {footer}
      </div>
    </div>
  )
}
