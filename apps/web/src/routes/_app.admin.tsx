import { useState } from "react"
import type { FormEvent } from "react"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { KeyRoundIcon, MailPlusIcon, PlusIcon, Trash2Icon } from "lucide-react"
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
import { ConfirmDialog, EmptyState, Field, PageHeader, useAction } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { CurrencySelect } from "@/components/crm/currency-select"
import { formatDate, formatDateTime } from "@/lib/format"
import { addInvite, createClient, getAdminOverview, listInvites, removeInvite, resetClientPassword } from "@/server/admin"
import type { ClientRow, InviteRow } from "@/server/admin"
import { useT } from "@/i18n"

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
  const { totals, clients, invites } = Route.useLoaderData()
  const t = useT()
  const [adding, setAdding] = useState(false)
  const [toReset, setToReset] = useState<ClientRow | null>(null)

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

      <Invites invites={invites} />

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
                <TableHead>{t("adm.col.login")}</TableHead>
                <TableHead className="w-12" />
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
                  <TableCell>{c.lastLogin ? formatDateTime(c.lastLogin) : t("adm.never")}</TableCell>
                  <TableCell>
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
    </div>
  )
}

function AddClientSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const blank = { organizationName: "", ownerName: "", ownerEmail: "", password: "", currency: "TND" }
  const t = useT()
  const [form, setForm] = useState(blank)
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => createClient({ data: { ...form, currency: form.currency as "TND" } }), t("adm.created"))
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
function Invites({ invites }: { invites: InviteRow[] }) {
  const t = useT()
  const [form, setForm] = useState({ email: "", note: "" })
  const [toRemove, setToRemove] = useState<InviteRow | null>(null)
  const { run, busy } = useAction()
  const signupUrl = typeof window !== "undefined" ? `${window.location.origin}/signup` : "/signup"
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => addInvite({ data: form }), t("adm.inv.added", { email: form.email.trim() }))
    if (ok) setForm({ email: "", note: "" })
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
              <TableHead className="hidden md:table-cell">{t("adm.inv.addedOn")}</TableHead>
              <TableHead className="w-12" />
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
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">{t("adm.inv.pending")}</span>
                  )}
                </TableCell>
                <TableCell className="hidden md:table-cell">{formatDate(i.createdAt)}</TableCell>
                <TableCell>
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
