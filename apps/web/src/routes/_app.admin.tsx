import { useEffect, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import { Link, createFileRoute, redirect } from "@tanstack/react-router"
import { CalendarClockIcon, FileTextIcon, KeyRoundIcon, MailPlusIcon, PlusIcon, SendIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { ConfirmDialog, EmptyState, Field, PageHeader, SelectNative, useAction } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { PasswordInput } from "@/components/crm/password-input"
import { CurrencySelect } from "@/components/crm/currency-select"
import { formatDate, formatDateTime, formatMoneyExact } from "@/lib/format"
import { PAYMENT_METHODS, computeTotals, currencyDecimals } from "@/lib/invoice-math"
import type { TKey } from "@/i18n"
import { addInvite, createClient, getAdminOverview, listInvites, recordSubscriptionPayment, removeInvite, resendInvite, resetClientPassword, setSubscription } from "@/server/admin"
import type { ClientRow, InviteRow, RevenueOverview } from "@/server/admin"
import { useT } from "@/i18n"
import { MONTH_CHOICES, PLANS, subscriptionOf, todayTunis } from "@/lib/subscription"
import type { Subscription } from "@/lib/subscription"

export const Route = createFileRoute("/_app/admin")({
  beforeLoad: ({ context }) => {
    if (!context.session.platformAdmin) throw redirect({ to: "/dashboard" })
  },
  loader: async () => {
    const [overview, invites] = await Promise.all([getAdminOverview(), listInvites()])
    return { ...overview, invites }
  },
  component: AdminPage,
})

function Stat({ label, value, testId, hint }: { label: string; value: ReactNode; testId: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-2xl font-semibold tabular-nums" data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function AdminPage() {
  const { totals, clients, invites, mailEnabled, revenue } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  const [adding, setAdding] = useState(false)
  const [toReset, setToReset] = useState<ClientRow | null>(null)
  const [toManage, setToManage] = useState<ClientRow | null>(null)

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t("adm.title")}
        description={t("adm.subtitle")}
        actions={
          <Button onClick={() => setAdding(true)}>
            <PlusIcon /> {t("adm.add")}
          </Button>
        }
      />

      <Revenue revenue={revenue} onOpen={(id) => setToManage(clients.find((c) => c.id === id) ?? null)} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat testId="adm-clients" label={t("adm.stat.clients")} value={totals.organizations} />
        <Stat testId="adm-users" label={t("adm.stat.users")} value={totals.users} />
        <Stat testId="adm-week" label={t("adm.stat.week")} value={totals.week} />
        <Stat testId="adm-month" label={t("adm.stat.month")} value={totals.month} />
      </div>
      {totals.demos > 0 && (
        <p className="text-sm text-muted-foreground" data-testid="adm-demos">{t("adm.stat.demos", { n: totals.demos })}</p>
      )}

      {!mailEnabled && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {t("adm.mail.off")}
        </p>
      )}

      <Invites invites={invites} mailEnabled={mailEnabled} />

      {clients.length === 0 ? (
        <EmptyState title={t("adm.empty")} hint={t("adm.emptyHint")} />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("adm.col.client")}</TableHead>
                <TableHead>{t("adm.col.owner")}</TableHead>
                <TableHead className="hidden md:table-cell text-right">{t("adm.col.users")}</TableHead>
                <TableHead className="hidden md:table-cell text-right">{t("adm.col.contacts")}</TableHead>
                <TableHead className="hidden md:table-cell text-right">{t("adm.col.deals")}</TableHead>
                <TableHead className="hidden xl:table-cell text-right">{t("adm.col.emails")}</TableHead>
                <TableHead className="hidden xl:table-cell text-right">{t("adm.col.whatsapp")}</TableHead>
                <TableHead className="hidden xl:table-cell text-right">{t("adm.col.agentUsage")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("adm.col.currency")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("adm.col.created")}</TableHead>
                <TableHead>{t("adm.col.sub")}</TableHead>
                <TableHead className="hidden sm:table-cell">{t("adm.col.plan")}</TableHead>
                <TableHead className="hidden lg:table-cell">{t("adm.col.login")}</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {clients.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>
                    <p>{c.ownerName ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">{c.ownerEmail}</p>
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-right tabular-nums">{c.users}</TableCell>
                  <TableCell className="hidden md:table-cell text-right tabular-nums">{c.contacts}</TableCell>
                  <TableCell className="hidden md:table-cell text-right tabular-nums">{c.deals}</TableCell>
                  <TableCell className="hidden xl:table-cell text-right tabular-nums">
                    {t("adm.col.inOut", { in: c.emailsReceived, out: c.emailsSent })}
                  </TableCell>
                  <TableCell className="hidden xl:table-cell text-right tabular-nums">
                    {t("adm.col.inOut", { in: c.whatsappReceived, out: c.whatsappSent })}
                  </TableCell>
                  <TableCell className="hidden xl:table-cell text-right tabular-nums">
                    {c.agentCalls} — {new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(c.agentCostUsd)}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{c.currency}</TableCell>
                  <TableCell className="hidden md:table-cell">{formatDate(c.createdAt)}</TableCell>
                  <TableCell>
                    <SubBadge sub={subscriptionOf(c)} />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <PlanBadge plan={c.plan} />
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">{c.lastLogin ? formatDateTime(c.lastLogin) : t("adm.never")}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {c.id !== session.organizationId && (
                      <Button variant="ghost" size="icon-sm" aria-label={t("adm.sub.manageAria", { name: c.name })} title={t("adm.sub.manage")} onClick={() => setToManage(c)}>
                        <CalendarClockIcon />
                      </Button>
                    )}
                    {c.ownerId && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("adm.resetAria", { name: c.name })}
                        onClick={() => setToReset(c)}
                      >
                        <KeyRoundIcon />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AddClientSheet open={adding} onOpenChange={setAdding} />
      <ResetSheet client={toReset} onClose={() => setToReset(null)} />
      <SubscriptionSheet client={toManage} onClose={() => setToManage(null)} revenue={revenue} mailEnabled={mailEnabled} />
    </div>
  )
}

function AddClientSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const blank = { organizationName: "", ownerName: "", ownerEmail: "", password: "", currency: "TND", months: "1", plan: "essentiel" }
  const t = useT()
  const [form, setForm] = useState(blank)
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => createClient({ data: { ...form, currency: form.currency as "TND", months: Number(form.months), plan: form.plan as "essentiel" } }), t("adm.created"))
    if (ok) {
      setForm(blank)
      onOpenChange(false)
    }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{t("adm.add")}</SheetTitle>
            <SheetDescription>{t("adm.addHint")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label={t("adm.f.org")} htmlFor="cl-org">
              <Input id="cl-org" required value={form.organizationName} onChange={(e) => setForm({ ...form, organizationName: e.target.value })} />
            </Field>
            <Field label={t("adm.f.owner")} htmlFor="cl-name">
              <Input id="cl-name" required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
            </Field>
            <Field label={t("adm.f.email")} htmlFor="cl-email">
              <Input id="cl-email" type="email" required value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
            </Field>
            <Field label={t("adm.f.currency")} htmlFor="cl-currency">
              <CurrencySelect id="cl-currency" value={form.currency} onChange={(v) => setForm({ ...form, currency: v })} />
            </Field>
            <Field label={t("adm.f.plan")} htmlFor="cl-plan">
              <SelectNative id="cl-plan" value={form.plan} onChange={(v) => setForm({ ...form, plan: v })} options={planOptions(t)} />
            </Field>
            <Field label={t("adm.f.months")} htmlFor="cl-months">
              <SelectNative id="cl-months" value={form.months} onChange={(v) => setForm({ ...form, months: v })} options={monthOptions(t)} />
            </Field>
            <Field label={t("team.f.password")} htmlFor="cl-pass">
              <PasswordInput id="cl-pass" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("adm.creating") : t("adm.create")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

function ResetSheet({ client, onClose }: { client: ClientRow | null; onClose: () => void }) {
  const t = useT()
  const [password, setPassword] = useState("")
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!client?.ownerId) return
    const ownerId = client.ownerId
    const ok = await run(() => resetClientPassword({ data: { userId: ownerId, password } }), t("team.resetDone"))
    if (ok) {
      setPassword("")
      onClose()
    }
  }
  return (
    <Sheet open={client !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{t("team.resetTitle")}</SheetTitle>
            <SheetDescription>{client ? t("adm.resetFor", { name: client.name, email: client.ownerEmail ?? "" }) : ""}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 px-4">
            <Field label={t("team.f.newPassword")} htmlFor="rs-pass">
              <PasswordInput id="rs-pass" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {t("team.reset")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

/** E-mails autorisés : le client paie, on ajoute son e-mail, il crée lui-même son compte sur /signup. */
function Invites({ invites, mailEnabled }: { invites: InviteRow[]; mailEnabled: boolean }) {
  const t = useT()
  const [form, setForm] = useState({ email: "", note: "", months: "1", plan: "essentiel" })
  const [toRemove, setToRemove] = useState<InviteRow | null>(null)
  const { run, busy } = useAction()
  const signupUrl = typeof window !== "undefined" ? `${window.location.origin}/signup` : "/signup"
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const email = form.email.trim()
    let sent = false
    const ok = await run(async () => {
      sent = (await addInvite({ data: { email, note: form.note, months: Number(form.months), plan: form.plan as "essentiel" } })).emailSent
    }, t(mailEnabled ? "adm.inv.addedMail" : "adm.inv.added", { email }))
    if (ok) {
      if (mailEnabled && !sent) toast.error(t("adm.inv.mailFailed"))
      setForm({ email: "", note: "", months: "1", plan: "essentiel" })
    }
  }
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4" aria-labelledby="inv-title">
      <div>
        <h2 id="inv-title" className="font-semibold">{t("adm.inv.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("adm.inv.hint", { url: signupUrl })}</p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
        <Input
          type="email"
          required
          aria-label={t("adm.inv.email")}
          placeholder={t("adm.inv.email")}
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          className="sm:max-w-xs"
        />
        <Input
          aria-label={t("adm.inv.note")}
          placeholder={t("adm.inv.note")}
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
          className="sm:max-w-xs"
        />
        <SelectNative ariaLabel={t("adm.f.months")} value={form.months} onChange={(v) => setForm({ ...form, months: v })} options={monthOptions(t)} className="sm:w-36" />
        <SelectNative ariaLabel={t("adm.f.plan")} value={form.plan} onChange={(v) => setForm({ ...form, plan: v })} options={planOptions(t)} className="sm:w-32" />
        <Button type="submit" disabled={busy}>
          <MailPlusIcon /> {t("adm.inv.add")}
        </Button>
      </form>
      {invites.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("adm.inv.empty")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("adm.inv.email")}</TableHead>
              <TableHead className="hidden md:table-cell">{t("adm.inv.noteCol")}</TableHead>
              <TableHead>{t("adm.inv.status")}</TableHead>
              <TableHead className="hidden md:table-cell">{t("adm.f.months")}</TableHead>
              <TableHead className="hidden md:table-cell">{t("adm.inv.addedOn")}</TableHead>
              <TableHead className="w-20" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {invites.map((i) => (
              <TableRow key={i.email}>
                <TableCell className="font-medium whitespace-normal break-all">{i.email}</TableCell>
                <TableCell className="hidden md:table-cell">{i.note ?? <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell>
                  {i.usedAt ? (
                    <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      {t("adm.inv.used", { date: formatDate(i.usedAt) })}
                    </span>
                  ) : (
                    <div className="grid gap-0.5">
                      <span className="w-fit rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">{t("adm.inv.pending")}</span>
                      <span className="text-xs text-muted-foreground">
                        {i.emailSentAt ? t("adm.inv.mailSent", { date: formatDateTime(i.emailSentAt) }) : t("adm.inv.mailNotSent")}
                      </span>
                    </div>
                  )}
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {monthLabel(t, i.months)} · <PlanBadge plan={i.plan} />
                </TableCell>
                <TableCell className="hidden md:table-cell">{formatDate(i.createdAt)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {!i.usedAt && mailEnabled && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("adm.inv.resendAria", { email: i.email })}
                      title={t("adm.inv.resend")}
                      onClick={() => void run(() => resendInvite({ data: { email: i.email } }), t("adm.inv.resent", { email: i.email }))}
                    >
                      <SendIcon />
                    </Button>
                  )}
                  <Button variant="ghost" size="icon-sm" aria-label={t("adm.inv.removeAria", { email: i.email })} onClick={() => setToRemove(i)}>
                    <Trash2Icon />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={t("adm.inv.removeTitle")}
        description={toRemove ? t(toRemove.usedAt ? "adm.inv.removeUsed" : "adm.inv.removeText", { email: toRemove.email }) : ""}
        confirmLabel={t("adm.inv.remove")}
        onConfirm={async () => {
          if (toRemove) await run(() => removeInvite({ data: { email: toRemove.email } }), t("adm.inv.removed"))
        }}
      />
    </section>
  )
}

type Translate = ReturnType<typeof useT>

const monthLabel = (t: Translate, months: number) => (months === 0 ? t("adm.sub.unlimited") : t(months === 1 ? "adm.sub.month.one" : "adm.sub.month.other", { n: months }))
const monthOptions = (t: Translate) => [...MONTH_CHOICES.map((m) => ({ value: String(m), label: monthLabel(t, m) })), { value: "0", label: t("adm.sub.unlimited") }]

function SubBadge({ sub }: { sub: Subscription }) {
  const t = useT()
  const tone: Record<Subscription["state"], string> = {
    unlimited: "bg-muted text-muted-foreground",
    active: "bg-emerald-50 text-emerald-700",
    expiring: "bg-amber-50 text-amber-700",
    grace: "bg-orange-100 text-orange-800",
    suspended: "bg-destructive/10 text-destructive",
  }
  const label =
    sub.state === "unlimited"
      ? t("adm.sub.unlimited")
      : sub.state === "suspended"
        ? t("adm.sub.suspended")
        : sub.state === "grace"
          ? t("adm.sub.grace", { date: formatDate(sub.cutoff) })
          : t(sub.state === "expiring" ? "adm.sub.expiring" : "adm.sub.active", { date: formatDate(sub.paidUntil) })
  return <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone[sub.state]}`}>{label}</span>
}

/** Prolonger après paiement, fixer une date, rendre illimité, suspendre ou réactiver. */
function SubscriptionSheet({ client, onClose, revenue, mailEnabled }: { client: ClientRow | null; onClose: () => void; revenue: RevenueOverview; mailEnabled: boolean }) {
  const t = useT()
  const { run, busy } = useAction()
  const [date, setDate] = useState("")
  const [rules, setRules] = useState({ reminderDays: "3", graceDays: "2" })
  useEffect(() => {
    if (!client) return
    setDate(client.paidUntil ?? "")
    setRules({ reminderDays: String(client.reminderDays), graceDays: String(client.graceDays) })
  }, [client])
  const sub = client ? subscriptionOf(client) : null
  const act = async (data: Parameters<typeof setSubscription>[0]["data"], done: string) => {
    if (await run(() => setSubscription({ data }), done)) onClose()
  }
  return (
    <Sheet open={client !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t("adm.sub.title", { name: client?.name ?? "" })}</SheetTitle>
          <SheetDescription>{t("adm.sub.hint")}</SheetDescription>
        </SheetHeader>
        {client && sub && (
          <div className="grid min-w-0 content-start gap-5 overflow-y-auto px-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {t("adm.sub.now")} <SubBadge sub={sub} />
            </div>
            {sub.cutoff && sub.state !== "suspended" && <p className="-mt-3 text-xs text-muted-foreground">{t("adm.sub.cutoffOn", { date: formatDate(sub.cutoff) })}</p>}
            <PaymentForm client={client} revenue={revenue} mailEnabled={mailEnabled} onDone={onClose} />
            <div className="grid gap-2 border-t pt-4">
              <p className="text-sm font-medium">{t("adm.sub.extend")}</p>
              <div className="flex flex-wrap gap-2">
                {MONTH_CHOICES.map((m) => (
                  <Button key={m} variant="outline" size="sm" disabled={busy} onClick={() => void act({ orgId: client.id, action: "extend", months: m }, t("adm.sub.extended"))}>
                    + {monthLabel(t, m)}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid gap-2">
              <label htmlFor="sub-date" className="text-sm font-medium">{t("adm.sub.setDate")}</label>
              <div className="flex min-w-0 gap-2">
                <Input id="sub-date" className="min-w-0" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                <Button variant="outline" disabled={busy || !date} onClick={() => void act({ orgId: client.id, action: "set", date }, t("adm.sub.saved"))}>
                  {t("common.save")}
                </Button>
              </div>
            </div>
            <div className="grid gap-2 border-t pt-4">
              <p className="text-sm font-medium">{t("adm.sub.rulesTitle")}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label={t("adm.sub.reminderDays")} htmlFor="sub-remind">
                  <Input id="sub-remind" type="number" min={0} max={60} value={rules.reminderDays} onChange={(e) => setRules({ ...rules, reminderDays: e.target.value })} />
                </Field>
                <Field label={t("adm.sub.graceDays")} htmlFor="sub-grace">
                  <Input id="sub-grace" type="number" min={0} max={60} value={rules.graceDays} onChange={(e) => setRules({ ...rules, graceDays: e.target.value })} />
                </Field>
              </div>
              <p className="text-xs text-muted-foreground">{t("adm.sub.rulesHint")}</p>
              <Button
                variant="outline"
                size="sm"
                className="w-fit"
                disabled={busy || rules.reminderDays === "" || rules.graceDays === ""}
                onClick={() => void act({ orgId: client.id, action: "rules", reminderDays: Number(rules.reminderDays), graceDays: Number(rules.graceDays) }, t("adm.sub.rulesSaved"))}
              >
                {t("common.save")}
              </Button>
            </div>
            <div className="grid gap-2 border-t pt-4">
              <p className="text-sm font-medium">{t("adm.sub.planTitle")}</p>
              <div className="flex gap-2">
                {PLANS.map((p) => (
                  <Button key={p} size="sm" variant={client.plan === p ? "default" : "outline"} disabled={busy || client.plan === p} onClick={() => void act({ orgId: client.id, action: "plan", plan: p }, t("adm.sub.planSaved"))}>
                    {t(p === "ia" ? "adm.plan.ia" : "adm.plan.essentiel")}
                  </Button>
                ))}
              </div>
            </div>
            {client.plan === "ia" && <AgentQuotaForm client={client} busy={busy} act={act} />}
            <PricingForm client={client} onDone={onClose} />
            <div className="flex flex-wrap gap-2 border-t pt-4">
              {sub.state !== "unlimited" && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ orgId: client.id, action: "unlimited" }, t("adm.sub.saved"))}>
                  {t("adm.sub.makeUnlimited")}
                </Button>
              )}
              {client.suspendedAt ? (
                <Button size="sm" disabled={busy} onClick={() => void act({ orgId: client.id, action: "reactivate" }, t("adm.sub.reactivated"))}>
                  {t("adm.sub.reactivate")}
                </Button>
              ) : (
                <Button variant="destructive" size="sm" disabled={busy} onClick={() => void act({ orgId: client.id, action: "suspend" }, t("adm.sub.suspendedDone"))}>
                  {t("adm.sub.suspendNow")}
                </Button>
              )}
            </div>
            {sub.state === "suspended" && !client.suspendedAt && <p className="text-xs text-muted-foreground">{t("adm.sub.autoHint")}</p>}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

/** Agent du client : appels et coût estimé du mois, limite mensuelle réglable. */
function AgentQuotaForm({ client, busy, act }: { client: ClientRow; busy: boolean; act: (data: Parameters<typeof setSubscription>[0]["data"], ok: string) => Promise<unknown> }) {
  const t = useT()
  const [quota, setQuota] = useState(String(client.agentQuota))
  const usd = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(client.agentCostUsd)
  return (
    <div className="grid gap-2 border-t pt-4" data-testid="adm-agent">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{t("adm.agent.title")}</p>
        <Link to="/agent" search={{ org: client.id, vue: "former" }} className="text-sm font-medium text-primary hover:underline" data-testid="adm-agent-train">
          {t("adm.agent.train")}
        </Link>
      </div>
      <p className="text-sm text-muted-foreground" data-testid="adm-agent-usage">
        {t("adm.agent.usage", { calls: client.agentCalls, quota: client.agentQuota, cost: usd })}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("adm.agent.quota")} htmlFor="adm-quota">
          <Input id="adm-quota" type="number" min={0} className="w-32" value={quota} onChange={(e) => setQuota(e.target.value)} />
        </Field>
        <Button size="sm" disabled={busy || quota === ""} onClick={() => void act({ orgId: client.id, action: "agentQuota", quota: Math.max(0, Math.round(Number(quota))) }, t("adm.agent.saved"))}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  )
}

const planOptions = (t: Translate) => PLANS.map((p) => ({ value: p, label: t(p === "ia" ? "adm.plan.ia" : "adm.plan.essentiel") }))

function PlanBadge({ plan }: { plan: string }) {
  const t = useT()
  const ia = plan === "ia"
  return (
    <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${ia ? "bg-blue-50 text-blue-700" : "bg-muted text-muted-foreground"}`}>
      {t(ia ? "adm.plan.ia" : "adm.plan.essentiel")}
    </span>
  )
}

const money = (v: number, cur: string) => formatMoneyExact(v, cur)
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(undefined, { month: "short" })

/** Vos chiffres de vendeur : encaissements, revenu annuel prévu, packs, échéances et clients coupés. */
function Revenue({ revenue: r, onOpen }: { revenue: RevenueOverview; onOpen: (orgId: string) => void }) {
  const t = useT()
  const max = Math.max(1, ...r.byMonth.map((m) => m.amount))
  const year = todayTunis().slice(0, 4)
  return (
    <section className="grid gap-3" aria-labelledby="rev-title">
      <h2 id="rev-title" className="sr-only">{t("adm.rev.title")}</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat testId="rev-year" label={t("adm.rev.year", { year })} value={money(r.year, r.currency)} hint={t("adm.rev.ttc")} />
        <Stat testId="rev-month" label={t("adm.rev.month")} value={money(r.month, r.currency)} hint={t("adm.rev.ttc")} />
        <Stat
          testId="rev-annual"
          label={t("adm.rev.annual")}
          value={money(r.annual, r.currency)}
          hint={r.withoutPrice ? t("adm.rev.noPrice", { n: r.withoutPrice }) : t("adm.rev.ht")}
        />
        <Stat
          testId="rev-plans"
          label={t("adm.rev.plans")}
          value={`${r.plans.essentiel} · ${r.plans.ia}`}
          hint={t("adm.rev.plansHint", { e: r.plans.essentiel, ia: r.plans.ia })}
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-sm font-medium">{t("adm.rev.chart")}</p>
          <div className="mt-3 flex h-28 items-end gap-1" role="img" aria-label={t("adm.rev.chart")}>
            {r.byMonth.map((m) => (
              <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${m.month} : ${money(m.amount, r.currency)}`}>
                <div className="w-full rounded-t bg-primary/80" style={{ height: `${Math.max(m.amount ? 4 : 1, (m.amount / max) * 96)}px`, opacity: m.amount ? 1 : 0.25 }} />
                <span className="text-[10px] text-muted-foreground">{monthName(m.month)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4" data-testid="rev-upcoming">
          <p className="text-sm font-medium">{t("adm.rev.upcoming")}</p>
          {r.upcoming.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">{t("adm.rev.none")}</p>
          ) : (
            <ul className="mt-2 grid gap-1.5 text-sm">
              {r.upcoming.slice(0, 6).map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2">
                  <button type="button" className="truncate text-left font-medium hover:underline" onClick={() => onOpen(u.id)}>
                    {u.name}
                  </button>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatDate(u.paidUntil)}
                    {u.price !== null ? ` · ${money(u.price, r.currency)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {r.suspended.length > 0 && (
            <div className="mt-3 border-t pt-3" data-testid="rev-suspended">
              <p className="text-sm font-medium text-destructive">{t("adm.rev.suspended", { n: r.suspended.length })}</p>
              <ul className="mt-1 grid gap-1 text-sm">
                {r.suspended.slice(0, 5).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2">
                    <button type="button" className="truncate text-left hover:underline" onClick={() => onOpen(s.id)}>
                      {s.name}
                    </button>
                    {s.ownerEmail && (
                      <a className="shrink-0 text-xs text-primary hover:underline" href={`mailto:${s.ownerEmail}`}>
                        {t("adm.rev.write")}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="rounded-xl border bg-card p-4" data-testid="rev-payments">
          <p className="text-sm font-medium">{t("adm.rev.payments")}</p>
          {r.payments.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">{t("adm.rev.noPayments")}</p>
          ) : (
            <ul className="mt-2 grid gap-1.5 text-sm">
              {r.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{p.orgName}</span>
                    <span className="text-xs text-muted-foreground"> · {formatDate(p.paidAt)}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
                    {money(p.amount, r.currency)}
                    {p.invoiceId && (
                      <Link to="/billing/$invoiceId" params={{ invoiceId: p.invoiceId }} className="text-primary" aria-label={t("adm.rev.invoiceAria", { n: p.invoiceNumber ?? "" })} title={p.invoiceNumber ?? ""}>
                        <FileTextIcon className="size-3.5" />
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

/** Paiement reçu : prolonge, crée la facture acquittée dans votre facturation et l'envoie au client. */
function PaymentForm({ client, revenue, mailEnabled, onDone }: { client: ClientRow; revenue: RevenueOverview; mailEnabled: boolean; onDone: () => void }) {
  const t = useT()
  const { run, busy } = useAction()
  const blank = () => ({
    amount: client.price !== null ? String(client.price) : "",
    months: String((MONTH_CHOICES as readonly number[]).includes(client.billingMonths) ? client.billingMonths : 12),
    paidAt: todayTunis(),
    method: "virement",
    invoice: true,
    email: mailEnabled && !!client.ownerEmail,
  })
  const [f, setF] = useState(blank)
  useEffect(() => setF(blank()), [client.id])
  const amount = Number(f.amount.replace(",", "."))
  const valid = f.amount.trim() !== "" && Number.isFinite(amount) && amount >= 0
  const totals = valid && f.invoice ? computeTotals([{ quantity: 1, unitPrice: amount, taxRate: revenue.taxRate }], revenue.stamp, currencyDecimals(revenue.currency)) : null
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    let res: Awaited<ReturnType<typeof recordSubscriptionPayment>> | null = null
    const ok = await run(async () => {
      res = await recordSubscriptionPayment({
        data: { orgId: client.id, amount, months: Number(f.months), paidAt: f.paidAt, method: f.method as "virement", invoice: f.invoice, email: f.invoice && f.email },
      })
    })
    if (!ok || !res) return
    const r: Awaited<ReturnType<typeof recordSubscriptionPayment>> = res
    const until = formatDate(r.paidUntil)
    if (r.invoiceNumber && r.emailSent) toast.ok(t("adm.pay.doneSent", { n: r.invoiceNumber, email: r.ownerEmail ?? "", date: until }))
    else if (r.invoiceNumber) {
      toast.ok(t("adm.pay.doneInvoice", { n: r.invoiceNumber, date: until }))
      if (f.email) toast.error(t("adm.pay.mailFailed"))
    } else toast.ok(t("adm.pay.done", { date: until }))
    onDone()
  }
  return (
    <form onSubmit={submit} className="grid min-w-0 gap-3 rounded-lg border bg-muted/30 p-3" aria-labelledby="pay-title">
      <p id="pay-title" className="text-sm font-medium">{t("adm.pay.title")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={t("adm.pay.amount", { cur: revenue.currency })} htmlFor="pay-amount">
          <Input id="pay-amount" inputMode="decimal" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <Field label={t("adm.pay.months")} htmlFor="pay-months">
          <SelectNative id="pay-months" value={f.months} onChange={(v) => setF({ ...f, months: v })} options={MONTH_CHOICES.map((m) => ({ value: String(m), label: monthLabel(t, m) }))} />
        </Field>
        <Field label={t("adm.pay.date")} htmlFor="pay-date">
          <Input id="pay-date" type="date" required value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} />
        </Field>
        <Field label={t("adm.pay.method")} htmlFor="pay-method">
          <SelectNative id="pay-method" value={f.method} onChange={(v) => setF({ ...f, method: v })} options={PAYMENT_METHODS.map((x) => ({ value: x, label: t(`bill.pay.method.${x}` as TKey) }))} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={f.invoice} onChange={(e) => setF({ ...f, invoice: e.target.checked })} />
        {t("adm.pay.invoice")}
      </label>
      <label className={`flex items-center gap-2 text-sm ${!f.invoice || !mailEnabled || !client.ownerEmail ? "opacity-50" : ""}`}>
        <input
          type="checkbox"
          className="size-4 accent-primary"
          disabled={!f.invoice || !mailEnabled || !client.ownerEmail}
          checked={f.invoice && f.email}
          onChange={(e) => setF({ ...f, email: e.target.checked })}
        />
        <span className="min-w-0 [overflow-wrap:anywhere]">{t("adm.pay.email", { email: client.ownerEmail ?? "—" })}</span>
      </label>
      {totals && (
        <p className="text-xs text-muted-foreground" data-testid="pay-total">
          {t("adm.pay.total", { ht: money(totals.subtotal, revenue.currency), tva: money(totals.taxTotal, revenue.currency), stamp: money(totals.stamp, revenue.currency), ttc: money(totals.total, revenue.currency) })}
        </p>
      )}
      <Button type="submit" size="sm" className="w-fit" disabled={busy || !valid}>
        {t("adm.pay.submit")}
      </Button>
    </form>
  )
}

/** Prix de l'abonnement et coordonnées imprimées sur la facture du client. */
function PricingForm({ client, onDone }: { client: ClientRow; onDone: () => void }) {
  const t = useT()
  const { run, busy } = useAction()
  const blank = () => ({
    price: client.price !== null ? String(client.price) : "",
    billingMonths: String(client.billingMonths),
    billingTaxId: client.billingTaxId ?? "",
    billingAddress: client.billingAddress ?? "",
  })
  const [f, setF] = useState(blank)
  useEffect(() => setF(blank()), [client.id])
  const price = f.price.trim() === "" ? null : Number(f.price.replace(",", "."))
  const valid = price === null || (Number.isFinite(price) && price >= 0)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(
      () =>
        setSubscription({
          data: { orgId: client.id, action: "pricing", price, billingMonths: Number(f.billingMonths), billingTaxId: f.billingTaxId.trim() || null, billingAddress: f.billingAddress.trim() || null },
        }),
      t("adm.price.saved"),
    )
    if (ok) onDone()
  }
  return (
    <form onSubmit={submit} className="grid min-w-0 gap-2 border-t pt-4" aria-labelledby="price-title">
      <p id="price-title" className="text-sm font-medium">{t("adm.price.title")}</p>
      <p className="text-sm text-muted-foreground">{t("dash.agent.monthly", { n: client.plan === "ia" ? 600 : 69 })}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={t("adm.price.price")} htmlFor="price-amount">
          <Input id="price-amount" inputMode="decimal" placeholder="0" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
        </Field>
        <Field label={t("adm.price.period")} htmlFor="price-months">
          <SelectNative id="price-months" value={f.billingMonths} onChange={(v) => setF({ ...f, billingMonths: v })} options={MONTH_CHOICES.map((m) => ({ value: String(m), label: monthLabel(t, m) }))} />
        </Field>
      </div>
      <Field label={t("adm.price.taxId")} htmlFor="price-tax">
        <Input id="price-tax" value={f.billingTaxId} onChange={(e) => setF({ ...f, billingTaxId: e.target.value })} />
      </Field>
      <Field label={t("adm.price.address")} htmlFor="price-address">
        <Input id="price-address" value={f.billingAddress} onChange={(e) => setF({ ...f, billingAddress: e.target.value })} />
      </Field>
      <p className="text-xs text-muted-foreground">{t("adm.price.hint")}</p>
      <Button type="submit" variant="outline" size="sm" className="w-fit" disabled={busy || !valid}>
        {t("common.save")}
      </Button>
    </form>
  )
}
