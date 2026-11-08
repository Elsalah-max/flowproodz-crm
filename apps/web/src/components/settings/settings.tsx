import { useState } from "react"
import type { FormEvent, ReactNode } from "react"
import { useNavigate, useRouteContext, useRouter, useSearch } from "@tanstack/react-router"
import { BuildingIcon, CheckIcon, DatabaseIcon, DownloadIcon, MonitorIcon, MoonIcon, PaletteIcon, ShieldCheckIcon, SunIcon, UserRoundIcon } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useTheme } from "@workspace/ui/components/theme-provider"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { CurrencySelect } from "@/components/crm/currency-select"
import { Field, useAction } from "@/components/crm/kit"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { PasswordInput } from "@/components/crm/password-input"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage } from "@/lib/format"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { listDeals } from "@/server/deals"
import { changeEmail, changePassword, updateMailPrefs, updateOrganization, updateProfile } from "@/server/team"
import type { CURRENCIES } from "@/server/util"

export const SETTING_SECTIONS = ["profile", "security", "appearance", "workspace", "data"] as const
export type SettingSection = (typeof SETTING_SECTIONS)[number]

const NAV: { group: TKey; items: { id: SettingSection; label: TKey; icon: LucideIcon }[] }[] = [
  {
    group: "set.group.account",
    items: [
      { id: "profile", label: "set.nav.profile", icon: UserRoundIcon },
      { id: "security", label: "set.nav.security", icon: ShieldCheckIcon },
      { id: "appearance", label: "set.nav.appearance", icon: PaletteIcon },
    ],
  },
  {
    group: "set.group.workspace",
    items: [
      { id: "workspace", label: "set.nav.workspace", icon: BuildingIcon },
      { id: "data", label: "set.nav.data", icon: DatabaseIcon },
    ],
  },
]

export function Settings() {
  const t = useI18n().t
  const { section } = useSearch({ from: "/_app/settings" })
  const navigate = useNavigate({ from: "/settings" })
  const active: SettingSection = section ?? "profile"

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("set.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("set.subtitle")}</p>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <nav aria-label={t("set.title")} className="w-full shrink-0 rounded-xl border bg-card p-3 lg:sticky lg:top-6 lg:w-60">
          {NAV.map((g) => (
            <div key={g.group} className="mb-3 last:mb-0">
              <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{t(g.group)}</p>
              <div className="flex flex-row gap-1 overflow-x-auto lg:flex-col lg:gap-0.5">
                {g.items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    aria-current={active === it.id ? "page" : undefined}
                    onClick={() => void navigate({ search: { section: it.id } })}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      active === it.id ? "bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <it.icon className={`size-4 ${active === it.id ? "text-primary" : ""}`} />
                    {t(it.label)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <main className="min-w-0 flex-1">
          {active === "profile" && <ProfileSection />}
          {active === "security" && <SecuritySection />}
          {active === "appearance" && <AppearanceSection />}
          {active === "workspace" && <WorkspaceSection />}
          {active === "data" && <DataSection />}
        </main>
      </div>
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card">
      <div className="border-b p-5">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <div className="grid gap-5 p-5">{children}</div>
    </section>
  )
}

function ProfileSection() {
  const t = useI18n().t
  const { session } = useRouteContext({ from: "/_app" })
  const { run, busy } = useAction()
  const [name, setName] = useState(session.name)
  const [mail, setMail] = useState({ email: "", password: "" })

  return (
    <Section title={t("set.profile.title")} hint={t("set.profile.hint")}>
      <form
        className="grid max-w-md gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void run(() => updateProfile({ data: { name } }), t("set.profile.saved"))
        }}
      >
        <Field label={t("set.profile.name")} htmlFor="p-name">
          <Input id="p-name" required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" className="w-fit" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>

      <form
        className="grid max-w-md gap-4 border-t pt-5"
        onSubmit={async (e: FormEvent) => {
          e.preventDefault()
          const ok = await run(() => changeEmail({ data: mail }), t("set.profile.emailSaved"))
          if (ok) setMail({ email: "", password: "" })
        }}
      >
        <div>
          <h3 className="text-sm font-medium">{t("set.profile.email")}</h3>
          <p className="text-xs text-muted-foreground">{t("set.profile.emailCurrent", { email: session.email })}</p>
        </div>
        <Field label={t("set.profile.newEmail")} htmlFor="p-newmail">
          <Input id="p-newmail" type="email" required value={mail.email} onChange={(e) => setMail({ ...mail, email: e.target.value })} />
        </Field>
        <Field label={t("set.profile.confirmPassword")} htmlFor="p-mailpw">
          <PasswordInput id="p-mailpw" required autoComplete="current-password" value={mail.password} onChange={(e) => setMail({ ...mail, password: e.target.value })} />
        </Field>
        <Button type="submit" variant="outline" className="w-fit" disabled={busy}>
          {t("set.profile.changeEmail")}
        </Button>
      </form>

      <DigestPrefs />
    </Section>
  )
}

/** Résumé du matin : e-mail de 8 h avec les tâches du jour, les retards et les nouveaux prospects. */
function DigestPrefs() {
  const t = useI18n().t
  const { session } = useRouteContext({ from: "/_app" })
  const { run, busy } = useAction()
  const [prefs, setPrefs] = useState({ dailyDigest: session.dailyDigest, mailLang: session.mailLang })
  return (
    <form
      className="grid max-w-md gap-4 border-t pt-5"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        void run(() => updateMailPrefs({ data: prefs }), t("set.digest.saved"))
      }}
    >
      <div>
        <h3 className="text-sm font-medium">{t("set.digest.title")}</h3>
        <p className="text-xs text-muted-foreground">{t("set.digest.hint")}</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={prefs.dailyDigest}
          onChange={(e) => setPrefs({ ...prefs, dailyDigest: e.target.checked })}
        />
        {t("set.digest.enable")}
      </label>
      <Field label={t("set.digest.lang")} htmlFor="p-maillang">
        <select
          id="p-maillang"
          className="h-9 w-fit rounded-md border bg-background px-3 text-sm"
          value={prefs.mailLang}
          onChange={(e) => setPrefs({ ...prefs, mailLang: e.target.value === "en" ? "en" : "fr" })}
        >
          <option value="fr">Français</option>
          <option value="en">English</option>
        </select>
      </Field>
      <Button type="submit" variant="outline" className="w-fit" disabled={busy}>
        {t("common.save")}
      </Button>
    </form>
  )
}

function SecuritySection() {
  const t = useI18n().t
  const { run, busy } = useAction()
  const [f, setF] = useState({ current: "", next: "", confirm: "" })

  return (
    <Section title={t("set.security.title")} hint={t("set.security.hint")}>
      <form
        className="grid max-w-md gap-4"
        onSubmit={async (e: FormEvent) => {
          e.preventDefault()
          if (f.next !== f.confirm) return toast.error(t("set.security.mismatch"))
          const ok = await run(() => changePassword({ data: { currentPassword: f.current, newPassword: f.next } }), t("set.security.saved"))
          if (ok) setF({ current: "", next: "", confirm: "" })
        }}
      >
        <Field label={t("set.security.current")} htmlFor="s-cur">
          <PasswordInput id="s-cur" required autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        </Field>
        <Field label={t("set.security.new")} htmlFor="s-new">
          <PasswordInput id="s-new" required minLength={8} autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        </Field>
        <Field label={t("set.security.confirm")} htmlFor="s-conf">
          <PasswordInput id="s-conf" required minLength={8} autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
        </Field>
        <Button type="submit" className="w-fit" disabled={busy}>
          {t("set.security.change")}
        </Button>
      </form>
    </Section>
  )
}

const THEMES = [
  { id: "light", icon: SunIcon, label: "set.appearance.light", desc: "set.appearance.lightDesc" },
  { id: "dark", icon: MoonIcon, label: "set.appearance.dark", desc: "set.appearance.darkDesc" },
  { id: "system", icon: MonitorIcon, label: "set.appearance.system", desc: "set.appearance.systemDesc" },
] as const satisfies readonly { id: string; icon: LucideIcon; label: TKey; desc: TKey }[]

function AppearanceSection() {
  const t = useI18n().t
  const { theme, setTheme } = useTheme()

  return (
    <Section title={t("set.appearance.title")} hint={t("set.appearance.hint")}>
      <div>
        <h3 className="text-sm font-medium">{t("set.appearance.theme")}</h3>
        <p className="mb-3 text-xs text-muted-foreground">{t("set.appearance.themeHint")}</p>
        <div role="radiogroup" aria-label={t("set.appearance.theme")} className="grid gap-3 sm:grid-cols-3">
          {THEMES.map((o) => {
            const on = theme === o.id
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                data-theme-option={o.id}
                onClick={() => setTheme(o.id)}
                className={`relative grid gap-1.5 rounded-xl border p-4 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${on ? "border-primary bg-primary/5 ring-2 ring-primary/30" : ""}`}
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <o.icon className="size-4" />
                  {t(o.label)}
                  {on && <CheckIcon className="ml-auto size-4 text-primary" />}
                </span>
                <span className="text-xs text-muted-foreground">{t(o.desc)}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="border-t pt-5">
        <h3 className="text-sm font-medium">{t("set.appearance.language")}</h3>
        <p className="mb-3 text-xs text-muted-foreground">{t("set.appearance.languageHint")}</p>
        <LanguageSwitcher />
      </div>
    </Section>
  )
}

function WorkspaceSection() {
  const t = useI18n().t
  const { session } = useRouteContext({ from: "/_app" })
  const router = useRouter()
  const { run, busy } = useAction()
  const owner = session.role === "owner"
  const [name, setName] = useState(session.organizationName)
  const [currency, setCurrency] = useState<string>(session.currency)

  return (
    <Section title={t("set.workspace.title")} hint={t("set.workspace.hint")}>
      <form
        className="grid max-w-md gap-4"
        onSubmit={async (e: FormEvent) => {
          e.preventDefault()
          await run(() => updateOrganization({ data: { name, currency: currency as (typeof CURRENCIES)[number] } }), t("set.workspace.saved"))
          await router.invalidate()
        }}
      >
        <Field label={t("set.workspace.name")} htmlFor="w-name">
          <Input id="w-name" required disabled={!owner} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("set.workspace.currency")} htmlFor="w-currency">
          <CurrencySelect id="w-currency" disabled={!owner} value={currency} onChange={setCurrency} />
          <p className="text-xs text-muted-foreground">{t("set.workspace.currencyHint")}</p>
        </Field>
        {owner ? (
          <Button type="submit" className="w-fit" disabled={busy}>
            {t("common.save")}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">{t("set.workspace.ownerOnly")}</p>
        )}
      </form>
    </Section>
  )
}

const csvCell = (v: string | number | null | undefined) => {
  const s = String(v ?? "")
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function DataSection() {
  const t = useI18n().t
  const [busy, setBusy] = useState<string | null>(null)

  const exportData = async (kind: "contacts" | "companies" | "deals") => {
    setBusy(kind)
    try {
      let rows: (string | number | null | undefined)[][] = []
      if (kind === "contacts") {
        const d = await listContacts({})
        rows = [["Prénom", "Nom", "E-mail", "Téléphone", "Pays", "Entreprise", "Statut"], ...d.map((c) => [c.firstName, c.lastName, c.email, c.phone, c.country, c.companyName, c.status])]
      } else if (kind === "companies") {
        const d = await listCompanies({})
        rows = [["Nom", "Site web", "E-mail", "Téléphone", "Adresse"], ...d.map((c) => [c.name, c.website, c.email, c.phone, c.address])]
      } else {
        const d = await listDeals({})
        rows = [["Titre", "Entreprise", "Contact", "Montant", "Étape", "Source"], ...d.map((x) => [x.name, x.companyName, x.contactName, x.amount, x.stage, x.source])]
      }
      if (rows.length === 1) return toast.error(t("set.data.empty"))
      const csv = "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n")
      const a = document.createElement("a")
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
      a.download = `${kind}-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(a.href)
      toast.ok(t("set.data.exported"))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const items = [
    { id: "contacts", label: t("set.data.contacts") },
    { id: "companies", label: t("set.data.companies") },
    { id: "deals", label: t("set.data.deals") },
  ] as const

  return (
    <Section title={t("set.data.title")} hint={t("set.data.hint")}>
      <ul className="divide-y rounded-lg border">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 p-4">
            <span className="text-sm font-medium">{i.label}</span>
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void exportData(i.id)}>
              <DownloadIcon /> {t("set.data.download")}
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

