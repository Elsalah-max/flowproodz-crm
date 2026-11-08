import { useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { AuthCard } from "@/components/auth/auth-card"
import { Field } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { errorMessage } from "@/lib/format"
import { useT } from "@/i18n"
import { resetPassword } from "@/server/session"

// Arrivée depuis le lien de l'e-mail : ?token=… (valide) ou ?error=INVALID_TOKEN (expiré ou déjà utilisé).
export const Route = createFileRoute("/reset-password")({
  validateSearch: z.object({ token: z.string().optional(), error: z.string().optional() }),
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const t = useT()
  const { token, error: urlError } = Route.useSearch()
  const [form, setForm] = useState({ password: "", confirm: "" })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError("")
    if (form.password !== form.confirm) {
      setError(t("login.mismatch"))
      return
    }
    setBusy(true)
    try {
      await resetPassword({ data: { token: token ?? "", password: form.password } })
      setDone(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (!token || urlError) {
    return (
      <AuthCard title={t("reset.invalidTitle")} subtitle={t("reset.invalid")}>
        <Button nativeButton={false} render={<Link to="/forgot-password" />}>{t("reset.again")}</Button>
      </AuthCard>
    )
  }
  if (done) {
    return (
      <AuthCard title={t("reset.doneTitle")} subtitle={t("reset.done")}>
        <Button nativeButton={false} render={<Link to="/login" />}>{t("login.submitLogin")}</Button>
      </AuthCard>
    )
  }
  return (
    <AuthCard title={t("reset.title")} subtitle={t("reset.sub")}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label={t("reset.new")} htmlFor="password">
          <PasswordInput id="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Field label={t("login.confirm")} htmlFor="confirm">
          <PasswordInput id="confirm" required autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        </Field>
        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? t("login.wait") : t("reset.submit")}
        </Button>
      </form>
    </AuthCard>
  )
}
