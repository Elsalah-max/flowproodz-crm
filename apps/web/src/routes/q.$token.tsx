import { useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { CheckCircle2Icon, PrinterIcon, XCircleIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { InvoiceDocument } from "@/components/billing/invoice-document"
import { QuoteStatusPill } from "@/components/billing/billing-ui"
import { Field } from "@/components/crm/kit"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { useT } from "@/i18n"
import { errorMessage, formatDate } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { getPublicQuote, respondToQuote } from "@/server/quotes"

/** Page du devis pour le client : lien secret, sans compte. Il peut l'accepter (avec son nom) ou le refuser. */
export const Route = createFileRoute("/q/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Devis" }, { name: "robots", content: "noindex, nofollow" }] }),
  loader: ({ params }) => getPublicQuote({ data: { token: params.token, today: localToday() } }),
  errorComponent: PublicError,
  component: PublicQuote,
})

function PublicError() {
  const t = useT()
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 p-6 text-center">
      <div className="max-w-sm rounded-xl border bg-card p-6">
        <img src="/brand/logo-dark.png" alt="Flowproodz" className="mx-auto mb-4 h-8 w-auto dark:hidden" />
        <p className="text-sm text-muted-foreground">{t("quote.public.notFound")}</p>
      </div>
    </div>
  )
}

function PublicQuote() {
  const { quote: q, items, issuer, issuerName } = Route.useLoaderData()
  const { token } = Route.useParams()
  const router = useRouter()
  const t = useT()
  const [mode, setMode] = useState<"accept" | "decline" | null>(null)
  const [name, setName] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const answer = async (decision: "accepted" | "declined") => {
    setBusy(true)
    setError("")
    try {
      await respondToQuote({ data: { token, today: localToday(), decision, name, note } })
      setMode(null)
      await router.invalidate()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const decided = q.status === "accepted" || q.status === "declined"

  return (
    <div className="min-h-svh bg-muted/30 px-4 py-6 print:bg-white print:p-0">
      <div className="mx-auto grid max-w-4xl gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold">{t("quote.public.title", { number: q.number })}</h1>
            <QuoteStatusPill status={q.status} />
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <Button variant="outline" onClick={() => window.print()}>
              <PrinterIcon /> {t("bill.action.print")}
            </Button>
          </div>
        </div>

        <section className="rounded-xl border bg-card p-4 print:hidden" data-testid="public-answer" aria-live="polite">
          {q.status === "sent" && (
            <div className="grid gap-3">
              <p className="text-sm">
                {t("quote.public.ask", { issuer: issuerName, date: formatDate(q.validUntil) })}
              </p>
              {mode === null && (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setMode("accept")} data-testid="public-accept">
                    <CheckCircle2Icon /> {t("quote.public.accept")}
                  </Button>
                  <Button variant="outline" onClick={() => setMode("decline")} data-testid="public-decline">
                    <XCircleIcon /> {t("quote.public.decline")}
                  </Button>
                </div>
              )}
              {mode === "accept" && (
                <form
                  className="grid gap-3 sm:max-w-md"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void answer("accepted")
                  }}
                >
                  <Field label={t("quote.public.name")} htmlFor="pq-name">
                    <Input id="pq-name" required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
                  </Field>
                  <Field label={t("quote.public.noteOptional")} htmlFor="pq-note">
                    <Textarea id="pq-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                  </Field>
                  <p className="text-xs text-muted-foreground">{t("quote.public.legal")}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={busy}>
                      <CheckCircle2Icon /> {t("quote.public.confirmAccept")}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setMode(null)}>
                      {t("common.cancel")}
                    </Button>
                  </div>
                </form>
              )}
              {mode === "decline" && (
                <form
                  className="grid gap-3 sm:max-w-md"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void answer("declined")
                  }}
                >
                  <Field label={t("quote.public.reason")} htmlFor="pq-reason">
                    <Textarea id="pq-reason" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="destructive" disabled={busy}>
                      <XCircleIcon /> {t("quote.public.confirmDecline")}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setMode(null)}>
                      {t("common.cancel")}
                    </Button>
                  </div>
                </form>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          )}
          {q.status === "expired" && <p className="text-sm">{t("quote.public.expired", { date: formatDate(q.validUntil) })}</p>}
          {decided && (
            <p className={`flex items-center gap-2 text-sm font-medium ${q.status === "accepted" ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>
              {q.status === "accepted" ? <CheckCircle2Icon className="size-5" /> : <XCircleIcon className="size-5" />}
              {t(q.status === "accepted" ? "quote.public.thanksAccepted" : "quote.public.thanksDeclined")}
            </p>
          )}
        </section>

        <InvoiceDocument
          kind="quote"
          invoice={q}
          items={items}
          issuer={issuer}
          decision={decided ? { status: q.status as "accepted" | "declined", by: q.decidedBy, at: q.decidedAt } : null}
        />
      </div>
    </div>
  )
}
