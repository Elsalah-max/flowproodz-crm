import { useState  } from "react"
import type {FormEvent} from "react";
import { createFileRoute } from "@tanstack/react-router"
import { KeyRoundIcon, PlusIcon, Trash2Icon } from "lucide-react"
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
import { ConfirmDialog, Field, PageHeader, Pill, SelectNative, useAction } from "@/components/crm/kit"
import { formatDate } from "@/lib/format"
import { addMember, listMembers, removeMember, resetMemberPassword  } from "@/server/team"
import type {TeamMember} from "@/server/team";

export const Route = createFileRoute("/_app/team")({
  loader: () => listMembers(),
  component: TeamPage,
})

function TeamPage() {
  const members = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const isOwner = session.role === "owner"
  const [adding, setAdding] = useState(false)
  const [toRemove, setToRemove] = useState<TeamMember | null>(null)
  const [toReset, setToReset] = useState<TeamMember | null>(null)
  const { run } = useAction()

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Équipe"
        description={`${members.length} membre${members.length > 1 ? "s" : ""}`}
        actions={
          isOwner && (
            <Button onClick={() => setAdding(true)}>
              <PlusIcon /> Ajouter un membre
            </Button>
          )
        }
      />
      <ul className="divide-y rounded-xl border bg-card">
        {members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
            <span className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-semibold">
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {m.name} {m.userId === session.userId && <span className="text-muted-foreground">(vous)</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">{m.email}</p>
            </div>
            <Pill tone={m.role === "owner" ? "violet" : "neutral"}>{m.role === "owner" ? "Propriétaire" : "Membre"}</Pill>
            <span className="text-xs text-muted-foreground">Depuis {formatDate(m.createdAt)}</span>
            {isOwner && m.userId !== session.userId && (
              <div className="flex gap-1">
                <Button variant="ghost" size="icon-sm" aria-label={`Réinitialiser le mot de passe de ${m.name}`} onClick={() => setToReset(m)}>
                  <KeyRoundIcon />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Retirer ${m.name}`} onClick={() => setToRemove(m)}>
                  <Trash2Icon />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <AddMemberSheet open={adding} onOpenChange={setAdding} />
      <ResetPasswordSheet member={toReset} onClose={() => setToReset(null)} />
      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title="Retirer ce membre ?"
        description={toRemove ? `${toRemove.name} perdra l'accès au CRM. Cette action est définitive.` : ""}
        confirmLabel="Retirer"
        onConfirm={async () => {
          if (toRemove) await run(() => removeMember({ data: { userId: toRemove.userId } }), "Membre retiré")
        }}
      />
    </div>
  )
}

function AddMemberSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "member" })
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(
      () => addMember({ data: { ...form, role: form.role as "owner" | "member" } }),
      "Membre ajouté",
    )
    if (ok) {
      setForm({ name: "", email: "", password: "", role: "member" })
      onOpenChange(false)
    }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>Ajouter un membre</SheetTitle>
            <SheetDescription>Communiquez-lui son e-mail et ce mot de passe provisoire. Il pourra le changer dans Paramètres.</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 px-4">
            <Field label="Nom *" htmlFor="m-name">
              <Input id="m-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="E-mail *" htmlFor="m-email">
              <Input id="m-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Mot de passe provisoire * (8 caractères min.)" htmlFor="m-pass">
              <Input id="m-pass" type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <Field label="Rôle" htmlFor="m-role">
              <SelectNative
                id="m-role"
                value={form.role}
                onChange={(v) => setForm({ ...form, role: v })}
                options={[
                  { value: "member", label: "Membre" },
                  { value: "owner", label: "Propriétaire" },
                ]}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Ajout…" : "Ajouter le membre"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

function ResetPasswordSheet({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const [password, setPassword] = useState("")
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!member) return
    const ok = await run(() => resetMemberPassword({ data: { userId: member.userId, password } }), "Mot de passe réinitialisé")
    if (ok) {
      setPassword("")
      onClose()
    }
  }
  return (
    <Sheet open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>Réinitialiser le mot de passe</SheetTitle>
            <SheetDescription>{member ? `Nouveau mot de passe pour ${member.name}.` : ""}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 px-4">
            <Field label="Nouveau mot de passe * (8 caractères min.)" htmlFor="r-pass">
              <Input id="r-pass" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Enregistrement…" : "Réinitialiser"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
