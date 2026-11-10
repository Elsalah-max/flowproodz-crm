import { useEffect, useState } from "react"
import { Link, useRouteContext } from "@tanstack/react-router"
import {
  ArrowRightIcon,
  Building2Icon,
  CheckIcon,
  FileSignatureIcon,
  HandshakeIcon,
  MailIcon,
  RocketIcon,
  UsersIcon,
  UserPlusIcon,
  XIcon,
  ZapIcon,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { toast } from "@/components/toast"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage } from "@/lib/format"
import { getOnboarding, markWelcomed, setOnboardingHidden } from "@/server/onboarding"
import type { OnboardingStep } from "@/server/onboarding"

type Data = Awaited<ReturnType<typeof getOnboarding>>

type To = "/billing/settings" | "/integrations" | "/contacts" | "/deals" | "/billing/quotes/new" | "/automations" | "/team"
const STEPS: Record<OnboardingStep, { icon: LucideIcon; to: To; second?: { to: To; label: TKey } }> = {
  company: { icon: Building2Icon, to: "/billing/settings" },
  email: { icon: MailIcon, to: "/integrations" },
  contacts: { icon: UsersIcon, to: "/contacts" },
  deal: { icon: HandshakeIcon, to: "/deals" },
  billing: { icon: FileSignatureIcon, to: "/billing/quotes/new" },
  automation: { icon: ZapIcon, to: "/automations" },
  team: { icon: UserPlusIcon, to: "/team", second: { to: "/integrations", label: "onb.step.team.second" } },
}

/** Carte « Bien démarrer » du tableau de bord et message de bienvenue à la première connexion. */
export function OnboardingCard() {
  const t = useT()
  const session = useRouteContext({ from: "/_app", select: (c) => c.session })
  const [data, setData] = useState<Data | null>(null)
  const [welcomeOpen, setWelcomeOpen] = useState(false)

  useEffect(() => {
    let alive = true
    getOnboarding()
      .then((d) => {
        if (!alive) return
        setData(d)
        setWelcomeOpen(d.welcome)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const closeWelcome = () => {
    setWelcomeOpen(false)
    void markWelcomed().catch(() => {})
  }
  const hide = async () => {
    try {
      await setOnboardingHidden({ data: { hidden: true } })
      setData((d) => (d ? { ...d, show: false } : d))
      toast.ok(t("onb.hidden"))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  if (!data) return null
  const owner = session.role === "owner"
  const firstName = session.name.split(" ")[0] ?? session.name
  const pct = Math.round((data.done / data.total) * 100)
  const next = data.steps.find((s) => !s.done)?.key

  return (
    <>
      {data.show && (
        <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="onb-title" data-testid="onboarding">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <RocketIcon className="size-5" />
              </span>
              <div>
                <h2 id="onb-title" className="font-semibold">
                  {t("onb.title")}
                </h2>
                <p className="text-sm text-muted-foreground">{t("onb.subtitle")}</p>
              </div>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label={t("onb.hide")} title={t("onb.hide")} onClick={() => void hide()} data-testid="onboarding-hide">
              <XIcon />
            </Button>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <div
              className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={data.total}
              aria-valuenow={data.done}
              aria-label={t("onb.progress", { done: data.done, total: data.total })}
            >
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="shrink-0 text-sm font-medium tabular-nums" data-testid="onboarding-progress">
              {t("onb.progress", { done: data.done, total: data.total })}
            </span>
          </div>

          <ol className="mt-4 grid gap-2 md:grid-cols-2">
            {data.steps.map((s, i) => {
              const meta = STEPS[s.key]
              const Icon = meta.icon
              return (
                <li
                  key={s.key}
                  data-testid={`onb-${s.key}`}
                  data-done={s.done}
                  className={`flex items-start gap-3 rounded-lg border p-3 ${s.key === next ? "border-primary/60 bg-primary/5" : ""} ${s.done ? "opacity-70" : ""}`}
                >
                  <span
                    className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      s.done ? "bg-emerald-600 text-white" : "border bg-background text-muted-foreground"
                    }`}
                    aria-hidden
                  >
                    {s.done ? <CheckIcon className="size-3.5" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={`flex items-center gap-1.5 text-sm font-medium ${s.done ? "line-through decoration-muted-foreground/60" : ""}`}>
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      {t(`onb.step.${s.key}.title` as TKey)}
                      <span className="sr-only">{s.done ? ` — ${t("onb.done")}` : ""}</span>
                    </p>
                    {!s.done && (
                      <>
                        <p className="mt-0.5 text-xs text-muted-foreground">{t(`onb.step.${s.key}.hint` as TKey)}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button size="sm" variant={s.key === next ? "default" : "outline"} nativeButton={false} render={<Link to={meta.to} />}>
                            {t(`onb.step.${s.key}.action` as TKey)} <ArrowRightIcon />
                          </Button>
                          {meta.second && (
                            <Button size="sm" variant="ghost" nativeButton={false} render={<Link to={meta.second.to} />}>
                              {t(meta.second.label)}
                            </Button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </section>
      )}

      <Dialog open={welcomeOpen} onOpenChange={(o) => !o && closeWelcome()}>
        <DialogContent data-testid="welcome">
          <DialogHeader>
            <DialogTitle>{t("onb.welcome.title", { name: firstName })}</DialogTitle>
            <DialogDescription>{owner ? t("onb.welcome.owner") : t("onb.welcome.member", { org: session.organizationName })}</DialogDescription>
          </DialogHeader>
          {owner && (
            <ul className="grid gap-2 text-sm">
              {(["1", "2", "3"] as const).map((k) => (
                <li key={k} className="flex gap-2">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" /> {t(`onb.welcome.point${k}`)}
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button onClick={closeWelcome} data-testid="welcome-start">
              <RocketIcon /> {owner && data.show ? t("onb.welcome.start") : t("onb.welcome.go")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
