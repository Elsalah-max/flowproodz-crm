import { useState } from "react"
import { DemoButton } from "@/components/demo-button"
import type { FormEvent, ReactNode } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { CheckIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Analytics } from "@/components/analytics"
import { Field } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { CurrencySelect } from "@/components/crm/currency-select"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { errorMessage } from "@/lib/format"
import { useT } from "@/i18n"
import { register, signIn } from "@/server/session"
import { verifyLoginCode } from "@/server/security"

export type SignupStatus = { open: boolean; invite: boolean; firstUser: boolean; google: boolean }

/** Logo (petit) + nom de marque. `dark` = logo foncé, pour un fond clair. */
function Wordmark({ className, dark }: { className?: string; dark?: boolean }) {
  return (
    <div className={`flex items-center gap-2 font-semibold tracking-tight ${className ?? ""}`}>
      <img src={dark ? "/brand/logo-dark.png" : "/brand/logo-white.png"} alt="" className="h-5 w-auto" />
      Flowproodz
    </div>
  )
}

/** Mini aperçu produit : colonnes de pipeline avec quelques cartes de deals, pour donner une vraie impression de CRM. */
function PipelinePreview() {
  const t = useT()
  const columns = [
    { label: t("stage.Qualification"), deals: [{ name: "Atelier Nour", amount: "3 200" }] },
    { label: t("stage.Proposition"), deals: [{ name: "Société Kefi", amount: "7 800" }, { name: "Groupe Lassoued", amount: "2 100" }] },
    { label: t("stage.Gagnée"), deals: [{ name: "Studio Amira", amount: "5 400" }] },
  ]
  return (
    <div className="relative z-10 rounded-xl border border-white/10 bg-white/[0.04] p-4 shadow-2xl backdrop-blur-sm">
      <div className="mb-3 flex items-center justify-between text-xs text-white/50">
        <span>{t("nav.pipeline")}</span>
        <span className="font-medium text-white/70">18 500 TND</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {columns.map((col) => (
          <div key={col.label} className="grid gap-2">
            <p className="truncate text-[10px] font-medium text-white/40 uppercase">{col.label}</p>
            {col.deals.map((d) => (
              <div key={d.name} className="rounded-lg border border-white/10 bg-white/[0.06] p-2">
                <p className="truncate text-[11px] text-white/80">{d.name}</p>
                <p className="text-[11px] font-medium text-[#FC5F00]">{d.amount} TND</p>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Panneau de marque à gauche (masqué sur mobile) : wordmark, promesse, aperçu produit, 3 points clés. */
function HeroPanel() {
  const t = useT()
  const points = [t("login.heroPoint1"), t("login.heroPoint2"), t("login.heroPoint3")]
  return (
    <div className="relative hidden w-[45%] flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#17212B] via-[#1c2733] to-[#0d1116] p-10 text-white md:flex">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{ backgroundImage: "radial-gradient(white 1px, transparent 1px)", backgroundSize: "24px 24px" }}
      />
      <div aria-hidden className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-[#FC5F00]/10 blur-3xl" />
      <div className="relative z-10 grid w-full max-w-md gap-6">
        <img src="/brand/logo-white.png" alt="Flowproodz" className="h-8 w-auto" />
        <h2 className="text-4xl leading-[1.1] font-bold">{t("login.heroTitle")}</h2>
        <p className="text-base text-white/70">{t("login.heroSub")}</p>
        <PipelinePreview />
        <ul className="grid gap-3 text-sm text-white/80">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-2">
              <CheckIcon className="mt-0.5 size-4 shrink-0 text-[#FC5F00]" />
              {p}
            </li>
          ))}
        </ul>
      </div>
      <p className="absolute bottom-10 left-10 z-10 text-xs text-white/40">© {new Date().getFullYear()} Flowproodz</p>
    </div>
  )
}

/** Coquille commune : panneau de marque + zone de formulaire centrée, pour les écrans de connexion/inscription/2FA. */
function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh">
      <HeroPanel />
      <div className="relative flex w-full flex-1 items-center justify-center bg-muted/30 p-4">
        <LanguageSwitcher className="absolute top-4 right-4" />
        {children}
      </div>
      <Analytics />
    </div>
  )
}

export function AuthPage({ signup, initialMode, urlError }: { signup: SignupStatus; initialMode: "login" | "register"; urlError?: string }) {
  const navigate = useNavigate()
  const t = useT()
  const [mode, setMode] = useState<"login" | "register">(signup.firstUser || (initialMode === "register" && signup.open) ? "register" : "login")
  const [error, setError] = useState(urlError ? t("login.googleError") : "")
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ name: "", organizationName: "", email: "", password: "", confirm: "", currency: "TND" })
  // Double authentification : 2e étape après le mot de passe.
  const [twoFactor, setTwoFactor] = useState(false)
  const [code, setCode] = useState("")
  const [useBackup, setUseBackup] = useState(false)
  const [trust, setTrust] = useState(false)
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
        const r = await signIn({ data: { email: form.email, password: form.password } })
        if (r.twoFactor) {
          setTwoFactor(true)
          return
        }
      }
      await navigate({ to: "/dashboard" })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const google = async () => {
    setError("")
    setBusy(true)
    try {
      const res = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "google", callbackURL: "/dashboard", newUserCallbackURL: "/dashboard", errorCallbackURL: initialMode === "register" ? "/signup?error=google" : "/login?error=google" }),
      })
      const body = (await res.json()) as { url?: string }
      if (!res.ok || !body.url) throw new Error(t("login.googleError"))
      window.location.href = body.url
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const submitCode = async (e: FormEvent) => {
    e.preventDefault()
    setError("")
    setBusy(true)
    try {
      await verifyLoginCode({ data: { code: code.replace(/\s/g, ""), backup: useBackup, trust } })
      await navigate({ to: "/dashboard" })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (twoFactor)
    return (
      <AuthShell>
        <form onSubmit={submitCode} className="grid w-full max-w-sm gap-4 rounded-xl border bg-card p-6 shadow-sm" data-testid="twofa-step">
          <div>
            <Wordmark dark className="mb-4 text-lg md:hidden" />
            <h1 className="text-xl font-semibold tracking-tight">{t("twofa.loginTitle")}</h1>
            <p className="text-sm text-muted-foreground">{useBackup ? t("twofa.loginBackupHint") : t("twofa.loginHint")}</p>
          </div>
          <Field label={useBackup ? t("twofa.backupCode") : t("twofa.code")} htmlFor="twofa-code">
            <Input
              id="twofa-code"
              required
              autoFocus
              inputMode={useBackup ? "text" : "numeric"}
              autoComplete="one-time-code"
              maxLength={useBackup ? 20 : 6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[#FC5F00]" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
            {t("twofa.trust")}
          </label>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy || !code.trim()}>
            {t("twofa.verify")}
          </Button>
          <button
            type="button"
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => {
              setUseBackup(!useBackup)
              setCode("")
              setError("")
            }}
          >
            {useBackup ? t("twofa.useApp") : t("twofa.useBackup")}
          </button>
        </form>
      </AuthShell>
    )

  return (
    <AuthShell>
      <form onSubmit={submit} className="grid w-full max-w-sm gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <div>
          <Wordmark dark className="mb-4 text-lg md:hidden" />
          <h1 className="text-xl font-semibold tracking-tight">
            {mode === "register" ? t("login.titleRegister") : t("login.titleLogin")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "register"
              ? signup.firstUser
                ? t("login.subRegisterFirst")
                : signup.invite
                  ? t("login.subInvite")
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
        {mode === "login" && (
          <Link to="/forgot-password" className="-mt-2 justify-self-end text-xs text-muted-foreground underline-offset-4 hover:underline">
            {t("login.forgot")}
          </Link>
        )}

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

        {initialMode === "register" && !signup.open && mode === "login" && (
          <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
            {t("login.closed")}
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        {mode === "register" && (
          <p className="text-xs text-muted-foreground" data-testid="legal-consent">
            {t("legal.consentBefore")}{" "}
            <Link to="/cgu" target="_blank" className="underline">
              {t("legal.terms")}
            </Link>{" "}
            {t("legal.consentAnd")}{" "}
            <Link to="/confidentialite" target="_blank" className="underline">
              {t("legal.privacy")}
            </Link>
            .
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? t("login.wait") : mode === "register" ? t("login.submitRegister") : t("login.submitLogin")}
        </Button>

        {signup.google && (mode === "login" || signup.open) && (
          <>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              {t("login.or")}
              <span className="h-px flex-1 bg-border" />
            </div>
            <Button type="button" variant="outline" disabled={busy} onClick={google}>
              <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
                <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
                <path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C1 16.4 0 20.1 0 24s1 7.6 2.6 10.8l7.9-6.1z" />
                <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
              </svg>
              {mode === "register" ? t("login.googleSignup") : t("login.google")}
            </Button>
          </>
        )}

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
        {mode === "login" && (
          <div className="grid gap-2 border-t pt-4 text-center">
            <p className="text-xs text-muted-foreground">{t("demo.loginHint")}</p>
            <DemoButton variant="outline" />
          </div>
        )}
      </form>
    </AuthShell>
  )
}
