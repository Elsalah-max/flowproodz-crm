import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon, BanIcon, CheckIcon, FileCheck2Icon, LinkIcon, RepeatIcon, MailIcon, MessageCircleIcon, PencilIcon, PrinterIcon, SendIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { ConfirmDialog, EmptyState, Field, Pill, SelectNative, useAction } from "@/components/crm/kit"
import { InvoiceDocument } from "@/components/billing/invoice-document"
import { StatusPill, TemplatePicker } from "@/components/billing/billing-ui"
import { toast } from "@/components/toast"
import { useI18n, useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDate, formatMoneyExact } from "@/lib/format"
import { PAYMENT_METHODS, localToday } from "@/lib/invoice-math"
import { normalizePhone, whatsappUrl } from "@/lib/whatsapp"
import type { InvoiceTemplate, PaymentMethod } from "@/lib/invoice-math"
import { addPayment, deleteInvoice, getInvoice, removePayment, saveInvoice, sendInvoiceEmail, setInvoiceStatus, setWithholdingCert } from "@/server/billing"

export const Route = createFileRoute("/_app/billing/$invoiceId")({
  loader: ({ params }) => getInvoice({ data: { id: params.invoiceId, today: localToday() } }),
  errorComponent: ({ error }) => (
    <EmptyState
      title={errorMessage(error)}
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/billing" />}>
          <ArrowLeftIcon /> Factures
        </Button>
      }
    />
  ),
  component: InvoiceDetail,
})

function InvoiceDetail() {
  const { invoice: inv, items, payments, issuer } = Route.useLoaderData()
  const t = useT()
  const navigate = useNavigate()
  const { run, busy } = useAction()
  const [confirm, setConfirm] = useState<"send" | "void" | "delete" | null>(null)
  const [mailOpen, setMailOpen] = useState(false)
  const [waOpen, setWaOpen] = useState(false)
  const [certOpen, setCertOpen] = useState(false)
  const [template, setTemplate] = useState<string>(inv.template)
  const cur = inv.currency
  const m = (v: number) => formatMoneyExact(v, cur)
  const canPay = inv.storedStatus === "sent" && inv.balance > 0

  const publicUrl = `${window.location.origin}/i/${inv.shareToken ?? ""}`

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      toast.ok(t("bill.link.copied"))
    } catch {
      toast.error(publicUrl)
    }
  }

  const changeTemplate = async (tpl: InvoiceTemplate) => {
    setTemplate(tpl)
    if (inv.storedStatus === "draft") return
    // Un modèle n'est qu'un habillage : il peut changer après l'envoi sans toucher aux montants.
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/billing" />}>
          <ArrowLeftIcon /> {t("bill.action.back")}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={inv.status} />
          {inv.storedStatus === "draft" && (
            <>
              <Button variant="outline" nativeButton={false} render={<Link to="/billing/edit/$invoiceId" params={{ invoiceId: inv.id }} />}>
                <PencilIcon /> {t("bill.action.edit")}
              </Button>
              <Button onClick={() => setConfirm("send")}>
                <SendIcon /> {t("bill.action.markSent")}
              </Button>
              <Button variant="outline" onClick={() => setConfirm("delete")}>
                <Trash2Icon /> {t("bill.action.delete")}
              </Button>
            </>
          )}
          {inv.storedStatus === "sent" && (
            <Button variant="outline" onClick={() => setConfirm("void")}>
              <BanIcon /> {t("bill.action.void")}
            </Button>
          )}
          {inv.storedStatus === "sent" && (
            <Button variant="outline" onClick={() => setMailOpen(true)}>
              <MailIcon /> {inv.status === "overdue" ? t("bill.mail.remind") : t("bill.mail.send")}
            </Button>
          )}
          {inv.storedStatus === "sent" && (
            <Button variant="outline" onClick={() => setWaOpen(true)}>
              <MessageCircleIcon /> {t("bill.wa.button")}
            </Button>
          )}
          {inv.storedStatus !== "void" && !inv.recurrenceId && (
            <Button variant="outline" nativeButton={false} render={<Link to="/billing/recurring/new" search={{ invoice: inv.id }} />} data-testid="inv-make-recurring">
              <RepeatIcon /> {t("rec.action.fromInvoice")}
            </Button>
          )}
          {inv.storedStatus !== "draft" && (
            <Button variant="outline" onClick={() => void copyLink()}>
              <LinkIcon /> {t("bill.link.copy")}
            </Button>
          )}
          <Button variant="outline" onClick={() => window.print()}>
            <PrinterIcon /> {t("bill.action.print")}
          </Button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-4">
          <InvoiceDocument invoice={inv} items={items} issuer={issuer} template={template} />
          <section className="grid gap-3 rounded-xl border bg-card p-4 print:hidden">
            <h2 className="text-sm font-medium">{t("bill.form.template")}</h2>
            <TemplatePicker value={template} onChange={(tpl) => void changeTemplate(tpl)} />
            {template !== inv.template && inv.storedStatus !== "draft" && (
              <p className="text-xs text-muted-foreground">{t("bill.tpl.previewOnly")}</p>
            )}
          </section>
        </div>

        <aside className="grid content-start gap-4 print:hidden">
          <section className="grid gap-2 rounded-xl border bg-card p-4">
            <Line label={t("bill.col.total")} value={m(inv.total)} />
            {inv.withholding > 0 && (
              <>
                <Line label={t("rs.form.line", { rate: String(inv.withholdingRate).replace(".", ",") })} value={`− ${m(inv.withholding)}`} />
                <Line label={t("rs.form.net")} value={m(inv.netToPay)} />
              </>
            )}
            <Line label={t("bill.col.paid")} value={m(inv.paid)} />
            <div className="flex items-center justify-between border-t pt-2 text-base font-semibold">
              <span>{t("bill.col.balance")}</span>
              <span className="tabular-nums" data-testid="detail-balance">
                {m(inv.storedStatus === "draft" || inv.storedStatus === "void" ? 0 : inv.balance)}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("bill.col.due")} : {formatDate(inv.dueDate)}
            </p>
            {inv.recurrenceId && (
              <Link to="/billing/recurring/$recurrenceId" params={{ recurrenceId: inv.recurrenceId }} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline" data-testid="inv-recurrence-link">
                <RepeatIcon className="size-3.5" /> {t("rec.fromRecurrence")}
              </Link>
            )}
            {inv.reminderCount > 0 && (
              <p className="text-xs text-muted-foreground" data-testid="detail-reminders">
                {t("bill.remind.sent", { n: inv.reminderCount, date: inv.lastRemindedOn ? formatDate(inv.lastRemindedOn) : "—" })}
              </p>
            )}
          </section>

          {inv.withholding > 0 && inv.storedStatus === "sent" && (
            <section className="grid gap-2 rounded-xl border bg-card p-4" data-testid="rs-card">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">{t("rs.card.title")}</h2>
                {inv.withholdingCertDate ? <Pill tone="green">{t("rs.card.ok")}</Pill> : <Pill tone="amber">{t("rs.card.missingPill")}</Pill>}
              </div>
              <p className="text-sm">
                {t("rs.card.amount")} : <span className="font-medium tabular-nums">{m(inv.withholding)}</span>
              </p>
              {inv.withholdingCertDate ? (
                <p className="text-sm" data-testid="rs-cert">
                  {t("rs.card.certOk", { date: formatDate(inv.withholdingCertDate) })}
                  {inv.withholdingCertRef ? ` · ${t("rs.card.certRef", { ref: inv.withholdingCertRef })}` : ""}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">{t("rs.card.certHint")}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant={inv.withholdingCertDate ? "outline" : "default"} size="sm" onClick={() => setCertOpen(true)}>
                  <FileCheck2Icon /> {inv.withholdingCertDate ? t("rs.action.edit") : t("rs.action.received")}
                </Button>
                {inv.withholdingCertDate && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => run(() => setWithholdingCert({ data: { id: inv.id, ref: null, date: null } }), t("rs.toast.cleared"))}
                  >
                    {t("rs.action.clear")}
                  </Button>
                )}
              </div>
            </section>
          )}

          <section className="grid gap-3 rounded-xl border bg-card p-4">
            <h2 className="text-sm font-medium">{t("bill.pay.title")}</h2>
            {payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("bill.pay.none")}</p>
            ) : (
              <ul className="divide-y">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div>
                      <p className="font-medium tabular-nums">{m(p.amount)}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(p.paidAt)} · {t(`bill.pay.method.${p.method}` as TKey)}
                        {p.reference ? ` · ${p.reference}` : ""}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("bill.pay.remove")}
                      disabled={busy}
                      onClick={() => run(() => removePayment({ data: { id: p.id } }), t("bill.toast.paymentRemoved"))}
                    >
                      <Trash2Icon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {canPay ? (
              <PaymentForm invoiceId={inv.id} balance={inv.balance} currency={cur} />
            ) : (
              inv.storedStatus === "draft" && <p className="text-xs text-muted-foreground">{t("bill.pay.sentFirst")}</p>
            )}
          </section>
        </aside>
      </div>

      <WhatsAppInvoiceDialog open={waOpen} onOpenChange={setWaOpen} number={inv.number} clientName={inv.clientName} defaultPhone={inv.contactPhone ?? ""} currency={cur} balance={inv.balance} dueDate={inv.dueDate} overdue={inv.status === "overdue"} link={publicUrl} issuer={issuer.legalName ?? ""} />
      <CertDialog
        key={`${inv.withholdingCertDate ?? "none"}-${certOpen}`}
        open={certOpen}
        onOpenChange={setCertOpen}
        invoiceId={inv.id}
        number={inv.number}
        amount={m(inv.withholding)}
        initialRef={inv.withholdingCertRef ?? ""}
        initialDate={inv.withholdingCertDate ?? localToday()}
      />
      <EmailInvoiceDialog open={mailOpen} onOpenChange={setMailOpen} invoiceId={inv.id} number={inv.number} defaultTo={inv.clientEmail ?? ""} overdue={inv.status === "overdue"} emailedAt={inv.emailedAt} />
      <ConfirmDialog
        open={confirm === "send"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("bill.confirm.sendTitle")}
        description={t("bill.confirm.sendText", { number: inv.number })}
        confirmLabel={t("bill.action.markSent")}
        onConfirm={async () => {
          await run(async () => {
            if (template !== inv.template) await persistTemplate(inv.id, template)
            await setInvoiceStatus({ data: { id: inv.id, status: "sent" } })
          }, t("bill.toast.sent"))
        }}
      />
      <ConfirmDialog
        open={confirm === "void"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("bill.confirm.voidTitle")}
        description={t("bill.confirm.voidText", { number: inv.number })}
        confirmLabel={t("bill.action.void")}
        onConfirm={async () => {
          await run(() => setInvoiceStatus({ data: { id: inv.id, status: "void" } }), t("bill.toast.voided"))
        }}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("bill.confirm.deleteTitle")}
        description={t("bill.confirm.deleteText", { number: inv.number })}
        confirmLabel={t("bill.action.delete")}
        onConfirm={async () => {
          await deleteInvoice({ data: { id: inv.id } })
          toast.ok(t("bill.toast.deleted"))
          await navigate({ to: "/billing" })
        }}
      />
    </div>
  )
}

// Le modèle choisi avant l'envoi est enregistré avec le brouillon.
async function persistTemplate(id: string, template: string) {
  const detail = await getInvoice({ data: { id, today: localToday() } })
  const inv = detail.invoice
  await saveInvoice({
    data: {
      id,
      companyId: inv.companyId,
      contactId: inv.contactId,
      clientName: inv.clientName,
      clientAddress: inv.clientAddress,
      clientTaxId: inv.clientTaxId,
      clientEmail: inv.clientEmail,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      template: template as InvoiceTemplate,
      applyStamp: inv.stamp > 0,
      withholdingRate: inv.withholding > 0 ? inv.withholdingRate : 0,
      notes: inv.notes,
      items: detail.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, taxRate: i.taxRate })),
    },
  })
}

/** Certificat de retenue à la source remis par le client. */
function CertDialog({
  open,
  onOpenChange,
  invoiceId,
  number,
  amount,
  initialRef,
  initialDate,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  invoiceId: string
  number: string
  amount: string
  initialRef: string
  initialDate: string
}) {
  const t = useT()
  const { run, busy } = useAction()
  const [ref, setRef] = useState(initialRef)
  const [date, setDate] = useState(initialDate)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => setWithholdingCert({ data: { id: invoiceId, ref: ref.trim() || null, date } }), t("rs.toast.saved"))
    if (ok) onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("rs.dialog.title")}</DialogTitle>
            <DialogDescription>{t("rs.dialog.desc", { number, amount })}</DialogDescription>
          </DialogHeader>
          <Field label={t("rs.dialog.ref")} htmlFor="rs-ref">
            <Input id="rs-ref" maxLength={100} value={ref} onChange={(e) => setRef(e.target.value)} />
          </Field>
          <Field label={t("rs.dialog.date")} htmlFor="rs-date">
            <Input id="rs-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy || !date}>
              <FileCheck2Icon /> {t("rs.dialog.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}

function PaymentForm({ invoiceId, balance, currency }: { invoiceId: string; balance: number; currency: string }) {
  const t = useT()
  const { run, busy } = useAction()
  const [f, setF] = useState({ amount: String(balance), paidAt: localToday(), method: "virement" as PaymentMethod, reference: "" })
  // Le solde baisse après chaque paiement enregistré : le montant proposé doit suivre, sinon on resoumet l'ancien montant par erreur.
  useEffect(() => {
    setF((s) => ({ ...s, amount: String(balance) }))
  }, [balance])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(
      () =>
        addPayment({
          data: { invoiceId, amount: Number(f.amount.replace(",", ".")), paidAt: f.paidAt, method: f.method, reference: f.reference },
        }),
      t("bill.toast.paymentAdded"),
    )
    if (ok) setF((s) => ({ ...s, reference: "" }))
  }

  return (
    <form onSubmit={submit} className="grid gap-3 border-t pt-3">
      <p className="text-xs text-muted-foreground">{t("bill.pay.balance", { amount: formatMoneyExact(balance, currency) })}</p>
      <Field label={t("bill.pay.amount")} htmlFor="pay-amount">
        <Input id="pay-amount" inputMode="decimal" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
      </Field>
      <Field label={t("bill.pay.date")} htmlFor="pay-date">
        <Input id="pay-date" type="date" required value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} />
      </Field>
      <Field label={t("bill.pay.method")} htmlFor="pay-method">
        <SelectNative
          id="pay-method"
          value={f.method}
          onChange={(v) => setF({ ...f, method: v as PaymentMethod })}
          options={PAYMENT_METHODS.map((x) => ({ value: x, label: t(`bill.pay.method.${x}` as TKey) }))}
        />
      </Field>
      <Field label={t("bill.pay.reference")} htmlFor="pay-ref">
        <Input id="pay-ref" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
      </Field>
      <Button type="submit" disabled={busy}>
        <CheckIcon /> {t("bill.pay.add")}
      </Button>
    </form>
  )
}

function EmailInvoiceDialog({
  open,
  onOpenChange,
  invoiceId,
  number,
  defaultTo,
  overdue,
  emailedAt,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  invoiceId: string
  number: string
  defaultTo: string
  overdue: boolean
  emailedAt: Date | string | null
}) {
  const { t, lang } = useI18n()
  const { run, busy } = useAction()
  const [to, setTo] = useState(defaultTo)
  const [message, setMessage] = useState("")

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const done = await run(() => sendInvoiceEmail({ data: { id: invoiceId, to, message, lang, today: localToday() } }), t("bill.mail.sent"))
    if (done) onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{overdue ? t("bill.mail.remindTitle", { number }) : t("bill.mail.title", { number })}</DialogTitle>
            <DialogDescription>{t("bill.mail.hint")}</DialogDescription>
          </DialogHeader>
          <Field label={t("bill.mail.to")} htmlFor="mail-to">
            <Input id="mail-to" type="email" required value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label={t("bill.mail.message")} htmlFor="mail-msg">
            <Textarea id="mail-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          {emailedAt && <p className="text-xs text-muted-foreground">{t("bill.mail.last", { date: formatDate(String(emailedAt).slice(0, 10)) })}</p>}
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

function WhatsAppInvoiceDialog({
  open,
  onOpenChange,
  number,
  clientName,
  defaultPhone,
  currency,
  balance,
  dueDate,
  overdue,
  link,
  issuer,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  number: string
  clientName: string
  defaultPhone: string
  currency: string
  balance: number
  dueDate: string
  overdue: boolean
  link: string
  issuer: string
}) {
  const { t, lang } = useI18n()
  const [phone, setPhone] = useState(defaultPhone)
  const amount = formatMoneyExact(balance, currency)
  const fr = lang === "fr"
  const draft = fr
    ? `Bonjour ${clientName},
${overdue ? `Sauf erreur de notre part, la facture ${number} n'est pas encore réglée.` : `Voici votre facture ${number}.`}
Montant à régler : ${amount}
Échéance : ${formatDate(dueDate)}
Voir la facture : ${link}
${issuer ? `Cordialement, ${issuer}` : "Cordialement"}`
    : `Hello ${clientName},
${overdue ? `Our records show invoice ${number} is still unpaid.` : `Here is your invoice ${number}.`}
Amount due: ${amount}
Due date: ${formatDate(dueDate)}
View the invoice: ${link}
${issuer ? `Kind regards, ${issuer}` : "Kind regards"}`
  const [text, setText] = useState(draft)
  const normalized = normalizePhone(phone, currency)

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setText(draft)
        onOpenChange(o)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("bill.wa.title", { number })}</DialogTitle>
          <DialogDescription>{t("bill.wa.hint")}</DialogDescription>
        </DialogHeader>
        <Field label={t("bill.wa.phone")} htmlFor="wa-phone">
          <Input id="wa-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+216 20 123 456" />
        </Field>
        <Field label={t("bill.wa.message")} htmlFor="wa-msg">
          <Textarea id="wa-msg" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {phone && !normalized && <p role="alert" className="text-sm text-destructive">{t("bill.wa.invalid")}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!normalized}
            onClick={() => {
              if (!normalized) return
              window.open(whatsappUrl(normalized, text), "_blank", "noopener")
              onOpenChange(false)
            }}
          >
            <MessageCircleIcon /> {t("bill.wa.open")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
