import { useState  } from "react"
import type {FormEvent} from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Field } from "@/components/crm/kit"
import { errorMessage } from "@/lib/format"
import { getSession, getSignupStatus, register, signIn } from "@/server/session"

export const Route = createFileRoute("/login")({
  beforeLoad: async () => {
    if (await getSession()) throw redirect({ to: "/dashboard" })
  },
  loader: () => getSignupStatus(),
  component: LoginPage,
})

function LoginPage() {
  const signup = Route.useLoaderData()
  const navigate = useNavigate()
  const [mode, setMode] = useState<"login" | "register">(signup.firstUser ? "register" : "login")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ name: "", organizationName: "", email: "", password: "" })
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError("")
    setBusy(true)
    try {
      if (mode === "register") {
        await register({ data: form })
      } else {
        await signIn({ data: { email: form.email, password: form.password } })
      }
      await navigate({ to: "/dashboard" })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 p-4">
      <form onSubmit={submit} className="grid w-full max-w-sm gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <div>
          <img src="/brand/logo-blue.png" alt="Flowproodz" className="mb-4 h-9 w-auto" />
          <h1 className="text-xl font-semibold tracking-tight">
            {mode === "register" ? "Créer votre espace Flowproodz" : "Connexion à Flowproodz"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "register"
              ? signup.firstUser
                ? "Créez le compte propriétaire de votre CRM."
                : "Créez votre compte et votre espace."
              : "Entrez vos identifiants pour continuer."}
          </p>
        </div>

        {mode === "register" && (
          <>
            <Field label="Votre nom" htmlFor="name">
              <Input id="name" required autoComplete="name" value={form.name} onChange={set("name")} />
            </Field>
            <Field label="Nom de l'entreprise" htmlFor="org">
              <Input id="org" required value={form.organizationName} onChange={set("organizationName")} />
            </Field>
          </>
        )}
        <Field label="E-mail" htmlFor="email">
          <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={set("email")} />
        </Field>
        <Field label="Mot de passe" htmlFor="password">
          <Input
            id="password"
            type="password"
            required
            minLength={mode === "register" ? 8 : undefined}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            value={form.password}
            onChange={set("password")}
          />
        </Field>

        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" disabled={busy}>
          {busy ? "Veuillez patienter…" : mode === "register" ? "Créer mon espace" : "Se connecter"}
        </Button>

        {signup.open && !signup.firstUser && (
          <button
            type="button"
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => {
              setError("")
              setMode(mode === "login" ? "register" : "login")
            }}
          >
            {mode === "login" ? "Pas encore de compte ? Créer un espace" : "Déjà un compte ? Se connecter"}
          </button>
        )}
      </form>
    </div>
  )
}
