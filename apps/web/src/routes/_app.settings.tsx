import { useState  } from "react"
import type {FormEvent} from "react";
import { createFileRoute } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Field, PageHeader, useAction } from "@/components/crm/kit"
import { changeEmail, changePassword, updateOrganization, updateProfile } from "@/server/team"

export const Route = createFileRoute("/_app/settings")({
  component: SettingsPage,
})

function SettingsPage() {
  const { session } = Route.useRouteContext()
  const isOwner = session.role === "owner"
  const [name, setName] = useState(session.name)
  const [orgName, setOrgName] = useState(session.organizationName)
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" })
  const [mail, setMail] = useState({ email: "", password: "" })
  const { run, busy } = useAction()

  const saveProfile = (e: FormEvent) => {
    e.preventDefault()
    return run(() => updateProfile({ data: { name } }), "Profil enregistré")
  }
  const saveEmail = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => changeEmail({ data: mail }), "E-mail modifié")
    if (ok) setMail({ email: "", password: "" })
  }
  const saveOrg = (e: FormEvent) => {
    e.preventDefault()
    return run(() => updateOrganization({ data: { name: orgName } }), "Entreprise enregistrée")
  }
  const savePassword = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => changePassword({ data: pw }), "Mot de passe modifié")
    if (ok) setPw({ currentPassword: "", newPassword: "" })
  }

  return (
    <div className="grid max-w-xl gap-6">
      <PageHeader title="Paramètres" description="Votre profil et votre espace de travail" />

      <form onSubmit={saveProfile} className="grid gap-4 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Profil</h2>
        <Field label="Nom" htmlFor="s-name">
          <Input id="s-name" required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" className="w-fit" disabled={busy}>
          Enregistrer
        </Button>
      </form>

      <form onSubmit={saveEmail} className="grid gap-4 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Adresse e-mail</h2>
        <p className="text-sm text-muted-foreground">Actuelle : {session.email}</p>
        <Field label="Nouvelle adresse e-mail" htmlFor="s-newmail">
          <Input id="s-newmail" type="email" required value={mail.email} onChange={(e) => setMail({ ...mail, email: e.target.value })} />
        </Field>
        <Field label="Mot de passe (pour confirmer)" htmlFor="s-mailpw">
          <Input id="s-mailpw" type="password" required autoComplete="current-password" value={mail.password} onChange={(e) => setMail({ ...mail, password: e.target.value })} />
        </Field>
        <Button type="submit" className="w-fit" disabled={busy}>
          Modifier l'e-mail
        </Button>
      </form>

      <form onSubmit={saveOrg} className="grid gap-4 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Entreprise</h2>
        <Field label="Nom de l'entreprise" htmlFor="s-org">
          <Input id="s-org" required value={orgName} disabled={!isOwner} onChange={(e) => setOrgName(e.target.value)} />
        </Field>
        {isOwner ? (
          <Button type="submit" className="w-fit" disabled={busy}>
            Enregistrer
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">Seul le propriétaire peut modifier ce nom.</p>
        )}
      </form>

      <form onSubmit={savePassword} className="grid gap-4 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Mot de passe</h2>
        <Field label="Mot de passe actuel" htmlFor="s-cur">
          <Input id="s-cur" type="password" required autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
        </Field>
        <Field label="Nouveau mot de passe (8 caractères min.)" htmlFor="s-new">
          <Input id="s-new" type="password" required minLength={8} autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
        </Field>
        <Button type="submit" className="w-fit" disabled={busy}>
          Modifier le mot de passe
        </Button>
      </form>
    </div>
  )
}
