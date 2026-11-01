import { useState } from "react"
import type { FormEvent } from "react"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { KeyRoundIcon, PlusIcon } from "lucide-react"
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
import { EmptyState, Field, PageHeader, useAction } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { CurrencySelect } from "@/components/crm/currency-select"
import { formatDate, formatDateTime } from "@/lib/format"
import { createClient, getAdminOverview, resetClientPassword } from "@/server/admin"
import type { ClientRow } from "@/server/admin"
import { useT } from "@/i18n"

export const Route = createFileRoute("/_app/admin")({
  beforeLoad: ({ context }) => {
    if (!context.session.platformAdmin) throw redirect({ to: "/dashboard" })
  },
  loader: () => getAdminOverview(),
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
  const { totals, clients } = Route.useLoaderData()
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
