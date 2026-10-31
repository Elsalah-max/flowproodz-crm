import { useState  } from "react"
import type {FormEvent} from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Field } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { CurrencySelect } from "@/components/crm/currency-select"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { errorMessage } from "@/lib/format"
import { useT } from "@/i18n"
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
  const t = useT()
  const [mode, setMode] = useState<"login" | "register">(signup.firstUser ? "register" : "login")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ name: "", organizationName: "", email: "", password: "", confirm: "", currency: "TND" })
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError("")
    if (mode === "register" && form.password !== form.confirm) {
      setError(t("login.mismatch"))
      return
    }
    setBusy(true)
    try {
      if (mode === "register") {
        await register({ data: { name: form.name, organizationName: form.organizationName, email: form.email, password: form.password, currency: form.currency as "TND" } })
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
    <div className="relative flex min-h-svh items-center justify-center bg-muted/30 p-4">
      <LanguageSwitcher className="absolute top-4 right-4" />
      <form onSubmit={submit} className="grid w-full max-w-sm gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <div>
          <img src="/brand/logo-dark.png" alt="Flowproodz" className="mb-4 h-9 w-auto" />
          <h1 className="text-xl font-semibold tracking-tight">
            {mode === "register" ? t("login.titleRegister") : t("login.titleLogin")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "register"
              ? signup.firstUser
                ? t("login.subRegisterFirst")
                : t("login.subRegister")
              : t("login.subLogin")}
          </p>
        </div>

        {mode === "register" && (
          <>
            <Field label={t("login.name")} htmlFor="name">
              <Input id="name" required autoComplete="name" value={form.name} onChange={set("name")} />
            </Field>
            <Field label={t("login.company")} htmlFor="org">
              <Input id="org" required value={form.organizationName} onChange={set("organizationName")} />
            </Field>
          </>
        )}
        <Field label={t("login.email")} htmlFor="email">
          <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={set("email")} />
        </Field>
        <Field label={t("login.password")} htmlFor="password">
          <PasswordInput
            id="password"
            required
            minLength={mode === "register" ? 8 : undefined}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            value={form.password}
            onChange={set("password")}
          />
        </Field>

        {mode === "register" && (
          <Field label={t("settings.currency")} htmlFor="currency">
            <CurrencySelect id="currency" value={form.currency} onChange={(v) => setForm((f) => ({ ...f, currency: v }))} />
          </Field>
        )}
        {mode === "register" && (
          <Field label={t("login.confirm")} htmlFor="confirm">
            <PasswordInput id="confirm" required autoComplete="new-password" value={form.confirm} onChange={set("confirm")} />
          </Field>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" disabled={busy}>
          {busy ? t("login.wait") : mode === "register" ? t("login.submitRegister") : t("login.submitLogin")}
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
            {mode === "login" ? t("login.toRegister") : t("login.toLogin")}
          </button>
        )}
      </form>
    </div>
  )
}
