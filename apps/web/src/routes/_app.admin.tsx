import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { CalendarClockIcon, KeyRoundIcon, MailPlusIcon, PlusIcon, SendIcon, Trash2Icon } from "lucide-react"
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
import { formatDate, formatDateTime } from "@/lib/format"
import { addInvite, createClient, getAdminOverview, listInvites, removeInvite, resendInvite, resetClientPassword, setSubscription } from "@/server/admin"
import type { ClientRow, InviteRow } from "@/server/admin"
import { useT } from "@/i18n"
import { MONTH_CHOICES, PLANS, subscriptionOf } from "@/lib/subscription"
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

function Stat({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" data-testid={testId}>
        {value}
      </p>
    </div>
  )
}

function AdminPage() {
  const { totals, clients, invites, mailEnabled } = Route.useLoaderData()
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

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat testId="adm-clients" label={t("adm.stat.clients")} value={totals.organizations} />
        <Stat testId="adm-users" label={t("adm.stat.users")} value={totals.users} />
        <Stat testId="adm-week" label={t("adm.stat.week")} value={totals.week} />
        <Stat testId="adm-month" label={t("adm.stat.month")} value={totals.month} />
      </div>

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
      <SubscriptionSheet client={toManage} onClose={() => setToManage(null)} />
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
function SubscriptionSheet({ client, onClose }: { client: ClientRow | null; onClose: () => void }) {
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
          <div className="grid content-start gap-5 overflow-y-auto px-4">
            <div className="flex items-center gap-2 text-sm">
              {t("adm.sub.now")} <SubBadge sub={sub} />
            </div>
            {sub.cutoff && sub.state !== "suspended" && <p className="-mt-3 text-xs text-muted-foreground">{t("adm.sub.cutoffOn", { date: formatDate(sub.cutoff) })}</p>}
            <div className="grid gap-2">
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
              <div className="flex gap-2">
                <Input id="sub-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                <Button variant="outline" disabled={busy || !date} onClick={() => void act({ orgId: client.id, action: "set", date }, t("adm.sub.saved"))}>
                  {t("common.save")}
                </Button>
              </div>
            </div>
            <div className="grid gap-2 border-t pt-4">
              <p className="text-sm font-medium">{t("adm.sub.rulesTitle")}</p>
              <div className="grid grid-cols-2 gap-2">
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
