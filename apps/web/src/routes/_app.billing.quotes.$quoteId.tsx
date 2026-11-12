import { useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon, CheckIcon, CopyIcon, LinkIcon, MailIcon, MessageCircleIcon, PencilIcon, PrinterIcon, ReceiptTextIcon, SendIcon, Trash2Icon, XIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { ConfirmDialog, EmptyState, Field, useAction } from "@/components/crm/kit"
import { InvoiceDocument } from "@/components/billing/invoice-document"
import { QuoteStatusPill } from "@/components/billing/billing-ui"
import { toast } from "@/components/toast"
import { useI18n, useT } from "@/i18n"
import { errorMessage, formatDate, formatDateTime, formatMoneyExact } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { normalizePhone, whatsappUrl } from "@/lib/whatsapp"
import { convertQuoteToInvoice, deleteQuote, duplicateQuote, getQuote, sendQuoteEmail, setQuoteStatus } from "@/server/quotes"

export const Route = createFileRoute("/_app/billing/quotes/$quoteId")({
  loader: ({ params }) => getQuote({ data: { id: params.quoteId, today: localToday() } }),
  errorComponent: ({ error }) => (
    <EmptyState
      title={errorMessage(error)}
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/billing/quotes" />}>
          <ArrowLeftIcon /> Devis
        </Button>
      }
    />
  ),
  component: QuoteDetail,
})

type Confirm = "send" | "delete" | "convert" | "accept" | "decline" | null

function QuoteDetail() {
  const { quote: q, items, issuer } = Route.useLoaderData()
  const t = useT()
  const navigate = useNavigate()
  const { run, busy } = useAction()
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [note, setNote] = useState("")
  const [mailOpen, setMailOpen] = useState(false)
  const [waOpen, setWaOpen] = useState(false)
  const m = (v: number) => formatMoneyExact(v, q.currency)
  const live = q.storedStatus !== "draft"
  const open = q.storedStatus === "sent"
  const canConvert = !q.invoiceId && (q.storedStatus === "sent" || q.storedStatus === "accepted")
  const publicUrl = `${window.location.origin}/q/${q.shareToken ?? ""}`

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      toast.ok(t("bill.link.copied"))
    } catch {
      toast.error(publicUrl)
    }
  }

  const duplicate = async () => {
    try {
      const { id } = await duplicateQuote({ data: { id: q.id, today: localToday() } })
      toast.ok(t("quote.toast.duplicated"))
      await navigate({ to: "/billing/quotes/edit/$quoteId", params: { quoteId: id } })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const convert = async () => {
    try {
      const { invoiceId } = await convertQuoteToInvoice({ data: { id: q.id, today: localToday() } })
      toast.ok(t("quote.toast.converted"))
      await navigate({ to: "/billing/$invoiceId", params: { invoiceId } })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/billing/quotes" />}>
          <ArrowLeftIcon /> {t("quote.back")}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <QuoteStatusPill status={q.status} />
          {q.storedStatus === "draft" && (
            <>
              <Button variant="outline" nativeButton={false} render={<Link to="/billing/quotes/edit/$quoteId" params={{ quoteId: q.id }} />}>
                <PencilIcon /> {t("bill.action.edit")}
              </Button>
              <Button onClick={() => setConfirm("send")}>
                <SendIcon /> {t("quote.action.markSent")}
              </Button>
              <Button variant="outline" onClick={() => setConfirm("delete")}>
                <Trash2Icon /> {t("bill.action.delete")}
              </Button>
            </>
          )}
          {canConvert && (
            <Button onClick={() => setConfirm("convert")} data-testid="quote-convert">
              <ReceiptTextIcon /> {t("quote.action.convert")}
            </Button>
          )}
          {q.invoiceId && (
            <Button variant="outline" nativeButton={false} render={<Link to="/billing/$invoiceId" params={{ invoiceId: q.invoiceId }} />} data-testid="quote-invoice-link">
              <ReceiptTextIcon /> {t("quote.action.viewInvoice", { number: q.invoiceNumber ?? "" })}
            </Button>
          )}
          {live && !q.invoiceId && (
            <>
              <Button variant="outline" onClick={() => setMailOpen(true)}>
                <MailIcon /> {t("quote.mail.button")}
              </Button>
              <Button variant="outline" onClick={() => setWaOpen(true)}>
                <MessageCircleIcon /> {t("bill.wa.button")}
              </Button>
              <Button variant="outline" onClick={() => void copyLink()}>
                <LinkIcon /> {t("bill.link.copy")}
              </Button>
            </>
          )}
          {live && (
            <Button variant="outline" onClick={() => void duplicate()}>
              <CopyIcon /> {t("quote.action.duplicate")}
            </Button>
          )}
          <Button variant="outline" onClick={() => window.print()}>
            <PrinterIcon /> {t("bill.action.print")}
          </Button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <InvoiceDocument
          kind="quote"
          invoice={q}
          items={items}
          issuer={issuer}
          decision={q.storedStatus === "accepted" || q.storedStatus === "declined" ? { status: q.storedStatus, by: q.decidedBy, at: q.decidedAt } : null}
        />

        <aside className="grid content-start gap-4 print:hidden">
          <section className="grid gap-2 rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between text-base font-semibold">
              <span>{t("bill.col.total")}</span>
              <span className="tabular-nums">{m(q.total)}</span>
            </div>
            <p className={`text-xs ${q.status === "expired" ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground"}`}>
              {t("quote.doc.validUntil")} {formatDate(q.validUntil)}
            </p>
            {q.emailedAt && <p className="text-xs text-muted-foreground">{t("bill.mail.last", { date: formatDate(new Date(q.emailedAt).toISOString().slice(0, 10)) })}</p>}
          </section>

          <section className="grid gap-3 rounded-xl border bg-card p-4" data-testid="quote-answer">
            <h2 className="text-sm font-medium">{t("quote.answer.title")}</h2>
            {q.storedStatus === "draft" && <p className="text-sm text-muted-foreground">{t("quote.answer.draft")}</p>}
            {open && (
              <>
                <p className="text-sm text-muted-foreground">{q.status === "expired" ? t("quote.answer.expired") : t("quote.answer.waiting")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setConfirm("accept")}>
                    <CheckIcon /> {t("quote.action.markAccepted")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setConfirm("decline")}>
                    <XIcon /> {t("quote.action.markDeclined")}
                  </Button>
                </div>
              </>
            )}
            {(q.storedStatus === "accepted" || q.storedStatus === "declined") && (
              <div className="grid gap-1 text-sm">
                <p className={q.storedStatus === "accepted" ? "font-medium text-emerald-700 dark:text-emerald-300" : "font-medium text-red-700 dark:text-red-300"}>
                  {t(q.storedStatus === "accepted" ? "quote.answer.accepted" : "quote.answer.declined", { name: q.decidedBy ?? "—" })}
                </p>
                {q.decidedAt && <p className="text-xs text-muted-foreground">{formatDateTime(q.decidedAt)}</p>}
                {q.decisionNote && <p className="whitespace-pre-line rounded-md bg-muted/50 p-2 text-sm">« {q.decisionNote} »</p>}
                {q.storedStatus === "accepted" && !q.invoiceId && <p className="text-xs text-muted-foreground">{t("quote.answer.nextStep")}</p>}
              </div>
            )}
          </section>
        </aside>
      </div>

      <QuoteEmailDialog open={mailOpen} onOpenChange={setMailOpen} quoteId={q.id} number={q.number} defaultTo={q.clientEmail ?? ""} />
      <QuoteWhatsAppDialog
        open={waOpen}
        onOpenChange={setWaOpen}
        number={q.number}
        clientName={q.clientName}
        defaultPhone={q.contactPhone ?? ""}
        amount={m(q.total)}
        validUntil={q.validUntil}
        link={publicUrl}
        issuer={issuer.legalName ?? ""}
        currency={q.currency}
      />
      <ConfirmDialog
        open={confirm === "send"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("quote.confirm.sendTitle")}
        description={t("quote.confirm.sendText", { number: q.number })}
        confirmLabel={t("quote.action.markSent")}
        onConfirm={async () => {
          await run(() => setQuoteStatus({ data: { id: q.id, status: "sent", note: null } }), t("quote.toast.sent"))
        }}
      />
      <ConfirmDialog
        open={confirm === "convert"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("quote.confirm.convertTitle")}
        description={t("quote.confirm.convertText", { number: q.number })}
        confirmLabel={t("quote.action.convert")}
        onConfirm={convert}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("quote.confirm.deleteTitle")}
        description={t("quote.confirm.deleteText", { number: q.number })}
        confirmLabel={t("bill.action.delete")}
        onConfirm={async () => {
          await deleteQuote({ data: { id: q.id } })
          toast.ok(t("quote.toast.deleted"))
          await navigate({ to: "/billing/quotes" })
        }}
      />
      <Dialog open={confirm === "accept" || confirm === "decline"} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const status = confirm === "accept" ? "accepted" : "declined"
              const ok = await run(() => setQuoteStatus({ data: { id: q.id, status, note } }), t(status === "accepted" ? "quote.toast.accepted" : "quote.toast.declined"))
              if (ok) {
                setConfirm(null)
                setNote("")
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>{confirm === "accept" ? t("quote.action.markAccepted") : t("quote.action.markDeclined")}</DialogTitle>
              <DialogDescription>{t("quote.mark.hint")}</DialogDescription>
            </DialogHeader>
            <Field label={t("quote.mark.note")} htmlFor="q-note">
              <Textarea id="q-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirm(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={busy}>
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function QuoteEmailDialog({ open, onOpenChange, quoteId, number, defaultTo }: { open: boolean; onOpenChange: (o: boolean) => void; quoteId: string; number: string; defaultTo: string }) {
  const { t, lang } = useI18n()
  const { run, busy } = useAction()
  const [to, setTo] = useState(defaultTo)
  const [message, setMessage] = useState("")
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const done = await run(() => sendQuoteEmail({ data: { id: quoteId, to, message, lang } }), t("quote.mail.sent"))
    if (done) onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("quote.mail.title", { number })}</DialogTitle>
            <DialogDescription>{t("quote.mail.hint")}</DialogDescription>
          </DialogHeader>
          <Field label={t("bill.mail.to")} htmlFor="qmail-to">
            <Input id="qmail-to" type="email" required value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label={t("bill.mail.message")} htmlFor="qmail-msg">
            <Textarea id="qmail-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              <MailIcon /> {t("bill.mail.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function QuoteWhatsAppDialog(p: {
  open: boolean
  onOpenChange: (o: boolean) => void
  number: string
  clientName: string
  defaultPhone: string
  amount: string
  validUntil: string
  link: string
  issuer: string
  currency: string
}) {
  const { t, lang } = useI18n()
  const [phone, setPhone] = useState(p.defaultPhone)
  const draft =
    lang === "fr"
      ? `Bonjour ${p.clientName},\nVoici notre devis ${p.number} : ${p.amount}.\nValable jusqu'au ${formatDate(p.validUntil)}.\nVous pouvez le consulter et l'accepter en un clic : ${p.link}\n${p.issuer ? `Cordialement, ${p.issuer}` : "Cordialement"}`
      : `Hello ${p.clientName},\nHere is our quote ${p.number}: ${p.amount}.\nValid until ${formatDate(p.validUntil)}.\nYou can view and accept it in one click: ${p.link}\n${p.issuer ? `Kind regards, ${p.issuer}` : "Kind regards"}`
  const [text, setText] = useState(draft)
  const normalized = normalizePhone(phone, p.currency)
  return (
    <Dialog
      open={p.open}
      onOpenChange={(o) => {
        if (o) setText(draft)
        p.onOpenChange(o)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("quote.wa.title", { number: p.number })}</DialogTitle>
          <DialogDescription>{t("bill.wa.hint")}</DialogDescription>
        </DialogHeader>
        <Field label={t("bill.wa.phone")} htmlFor="qwa-phone">
          <Input id="qwa-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+216 20 123 456" />
        </Field>
        <Field label={t("bill.wa.message")} htmlFor="qwa-msg">
          <Textarea id="qwa-msg" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {phone && !normalized && <p role="alert" className="text-sm text-destructive">{t("bill.wa.invalid")}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => p.onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!normalized}
            onClick={() => {
              if (!normalized) return
              window.open(whatsappUrl(normalized, text), "_blank", "noopener")
              p.onOpenChange(false)
            }}
          >
            <MessageCircleIcon /> {t("bill.wa.open")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
