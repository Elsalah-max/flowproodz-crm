import { createFileRoute } from "@tanstack/react-router"
import { PrinterIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { InvoiceDocument } from "@/components/billing/invoice-document"
import { StatusPill } from "@/components/billing/billing-ui"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { useT } from "@/i18n"
import { localToday } from "@/lib/invoice-math"
import { getPublicInvoice } from "@/server/billing"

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
  const { invoice, items, issuer } = Route.useLoaderData()
  const t = useT()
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
        <InvoiceDocument invoice={invoice} items={items} issuer={issuer} />
      </div>
    </div>
  )
}
