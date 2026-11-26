import { useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { CreditCardIcon, PrinterIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { InvoiceDocument } from "@/components/billing/invoice-document"
import { StatusPill } from "@/components/billing/billing-ui"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { useT } from "@/i18n"
import { localToday } from "@/lib/invoice-math"
import { getPublicInvoice } from "@/server/billing"
import { payInvoiceOnline } from "@/server/konnect"
import { errorMessage, formatMoneyExact } from "@/lib/format"

/** Page de consultation d'une facture par le client : lien secret, lecture seule, sans compte. */
export const Route = createFileRoute("/i/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Facture" }, { name: "robots", content: "noindex, nofollow" }] }),
  loader: ({ params }) => getPublicInvoice({ data: { token: params.token, today: localToday() } }),
  errorComponent: PublicError,
  component: PublicInvoice,
})

function PublicError() {
  const t = useT()
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 p-6 text-center">
      <div className="max-w-sm rounded-xl border bg-card p-6">
        <img src="/brand/logo-dark.png" alt="Flowproodz" className="mx-auto mb-4 h-8 w-auto dark:hidden" />
        <p className="text-sm text-muted-foreground">{t("bill.public.notFound")}</p>
      </div>
    </div>
  )
}

function PublicInvoice() {
  const { invoice, items, issuer, payWith } = Route.useLoaderData()
  const { token } = Route.useParams()
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // Retour depuis la page de paiement : « ok » (le paiement est revérifié chez le fournisseur au chargement) ou « échec ».
  const back = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("paiement") : null
  const pay = async (provider: (typeof payWith)[number]) => {
    setBusy(true)
    setError("")
    try {
      const { payUrl } = await payInvoiceOnline({ data: { token, provider } })
      window.location.href = payUrl
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  return (
    <div className="min-h-svh bg-muted/30 px-4 py-6 print:bg-white print:p-0">
      <div className="mx-auto grid max-w-4xl gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold">{t("bill.public.title")}</h1>
            <StatusPill status={invoice.status} />
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <Button variant="outline" onClick={() => window.print()}>
              <PrinterIcon /> {t("bill.action.print")}
            </Button>
          </div>
        </div>
        {back === "ok" && invoice.balance > 0 && (
          <p role="status" className="rounded-xl border bg-card p-3 text-sm print:hidden">
            {t("pay.back.pending")}
          </p>
        )}
        {back === "echec" && invoice.balance > 0 && (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm print:hidden">
            {t("pay.back.failed")}
          </p>
        )}
        {payWith.length > 0 && invoice.balance > 0 && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4 print:hidden" data-testid="pay-online">
            <div>
              <p className="font-medium">{t("pay.title", { amount: formatMoneyExact(invoice.balance, invoice.currency) })}</p>
              <p className="text-sm text-muted-foreground">{payWith.length === 1 && payWith[0] === "konnect" ? t("pay.hint") : t("pay.hint.choose")}</p>
              {error && (
                <p role="alert" className="mt-1 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {payWith.map((p, i) => (
                <Button key={p} size="lg" variant={i === 0 ? "default" : "outline"} disabled={busy} onClick={() => void pay(p)} data-testid={`pay-online-${p}`}>
                  <CreditCardIcon /> {busy ? t("pay.redirect") : payWith.length === 1 ? t("pay.cta") : t(`pay.with.${p}`)}
                </Button>
              ))}
            </div>
          </section>
        )}
        <InvoiceDocument invoice={invoice} items={items} issuer={issuer} />
      </div>
    </div>
  )
}
