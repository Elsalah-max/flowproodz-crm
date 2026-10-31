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
  const [adding, setAdding] = useState(false)
  const [toReset, setToReset] = useState<ClientRow | null>(null)

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Administration"
        description="Vos clients et leur activité sur Flowproodz"
        actions={
          <Button onClick={() => setAdding(true)}>
            <PlusIcon /> Ajouter un client
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat testId="adm-clients" label="Clients (espaces)" value={totals.organizations} />
        <Stat testId="adm-users" label="Utilisateurs" value={totals.users} />
        <Stat testId="adm-week" label="Nouveaux clients, 7 jours" value={totals.week} />
        <Stat testId="adm-month" label="Nouveaux clients, 30 jours" value={totals.month} />
      </div>

      {clients.length === 0 ? (
        <EmptyState title="Aucun client" hint="Ajoutez votre premier client." />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Responsable</TableHead>
                <TableHead className="text-right">Utilisateurs</TableHead>
                <TableHead className="text-right">Contacts</TableHead>
                <TableHead className="text-right">Opportunités</TableHead>
                <TableHead>Monnaie</TableHead>
                <TableHead>Créé le</TableHead>
                <TableHead>Dernière connexion</TableHead>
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
                  <TableCell className="text-right tabular-nums">{c.users}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.contacts}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.deals}</TableCell>
                  <TableCell>{c.currency}</TableCell>
                  <TableCell>{formatDate(c.createdAt)}</TableCell>
                  <TableCell>{c.lastLogin ? formatDateTime(c.lastLogin) : "Jamais"}</TableCell>
                  <TableCell>
                    {c.ownerId && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Réinitialiser le mot de passe de ${c.name}`}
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
  const [form, setForm] = useState(blank)
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => createClient({ data: { ...form, currency: form.currency as "TND" } }), "Client créé")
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
            <SheetTitle>Ajouter un client</SheetTitle>
            <SheetDescription>
              Crée l'espace du client et le compte de son responsable. Communiquez-lui son e-mail et ce mot de passe
              provisoire : il pourra les modifier dans Paramètres.
            </SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label="Nom de l'entreprise *" htmlFor="cl-org">
              <Input id="cl-org" required value={form.organizationName} onChange={(e) => setForm({ ...form, organizationName: e.target.value })} />
            </Field>
            <Field label="Nom du responsable *" htmlFor="cl-name">
              <Input id="cl-name" required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
            </Field>
            <Field label="E-mail du responsable *" htmlFor="cl-email">
              <Input id="cl-email" type="email" required value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
            </Field>
            <Field label="Monnaie" htmlFor="cl-currency">
              <CurrencySelect id="cl-currency" value={form.currency} onChange={(v) => setForm({ ...form, currency: v })} />
            </Field>
            <Field label="Mot de passe provisoire * (8 caractères min.)" htmlFor="cl-pass">
              <PasswordInput id="cl-pass" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Création…" : "Créer le client"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

function ResetSheet({ client, onClose }: { client: ClientRow | null; onClose: () => void }) {
  const [password, setPassword] = useState("")
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!client?.ownerId) return
    const ownerId = client.ownerId
    const ok = await run(() => resetClientPassword({ data: { userId: ownerId, password } }), "Mot de passe réinitialisé")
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
            <SheetTitle>Réinitialiser le mot de passe</SheetTitle>
            <SheetDescription>{client ? `Responsable de ${client.name} : ${client.ownerEmail}` : ""}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 px-4">
            <Field label="Nouveau mot de passe * (8 caractères min.)" htmlFor="rs-pass">
              <PasswordInput id="rs-pass" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              Réinitialiser
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
