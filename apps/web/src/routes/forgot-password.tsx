import { useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { AuthCard } from "@/components/auth/auth-card"
import { Field } from "@/components/crm/kit"
import { errorMessage } from "@/lib/format"
import { useT } from "@/i18n"
import { requestPasswordReset } from "@/server/session"

export const Route = createFileRoute("/forgot-password")({ component: ForgotPasswordPage })

function ForgotPasswordPage() {
  const t = useT()
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError("")
    setBusy(true)
    try {
      await requestPasswordReset({ data: { email } })
      setDone(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard title={t("forgot.title")} subtitle={done ? undefined : t("forgot.sub")}>
      {done ? (
        <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
          {t("forgot.sent", { email })}
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-4">
          <Field label={t("login.email")} htmlFor="email">
            <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? t("login.wait") : t("forgot.submit")}
          </Button>
        </form>
      )}
      <Link to="/login" className="text-center text-sm text-muted-foreground underline-offset-4 hover:underline">
        {t("forgot.back")}
      </Link>
    </AuthCard>
  )
}
