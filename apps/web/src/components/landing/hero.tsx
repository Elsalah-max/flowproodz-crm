import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { motion } from "motion/react"
import { ArrowRight, LayoutDashboard, Mail, Users } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { HeroBackground } from "./hero-background"
import { pressable, step } from "./motion"

const TABS: { id: string; label: TKey; icon: typeof Users }[] = [
  { id: "dashboard", label: "lp.hero.tab.dashboard", icon: LayoutDashboard },
  { id: "contacts", label: "lp.hero.tab.contacts", icon: Users },
  { id: "inbox", label: "lp.hero.tab.inbox", icon: Mail },
]

export function Hero() {
  const t = useT()
  const [tab, setTab] = useState(TABS[0])

  return (
    <section id="accueil" className="relative isolate overflow-hidden">
      <HeroBackground />
      <div className="mx-auto max-w-7xl px-4 pt-20 sm:px-6 sm:pt-28 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p
            className="hero-in mb-5 inline-flex items-center gap-2 rounded-full border bg-card px-3.5 py-1 text-xs font-medium text-muted-foreground"
            style={step(0)}
          >
            <span className="size-2 rounded-full bg-[#FC5F00]" />
            {t("lp.hero.badge")}
          </p>
          <h1
            className="hero-in text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-[#17212B] sm:text-5xl lg:text-6xl dark:text-white"
            style={step(1)}
          >
            {t("lp.hero.title1")}
            <br />
            <span className="text-primary">{t("lp.hero.title2")}</span>
          </h1>
          <p
            className="hero-in mx-auto mt-6 max-w-2xl text-pretty text-base leading-7 text-muted-foreground sm:text-lg"
            style={step(2)}
          >
            {t("lp.hero.text")}
          </p>
          <div className="hero-in mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row" style={step(3)}>
            <motion.div {...pressable}>
              <Link to="/signup" className={`${buttonVariants({ size: "lg" })} h-11 gap-2 px-6`}>
                {t("lp.hero.cta")}
                <ArrowRight className="size-4" />
              </Link>
            </motion.div>
            <motion.div {...pressable}>
              <a href="#fonctionnalites" className={`${buttonVariants({ size: "lg", variant: "outline" })} h-11 px-6`}>
                {t("lp.hero.secondary")}
              </a>
            </motion.div>
          </div>
        </div>

        <div className="hero-in mx-auto mt-14 max-w-6xl pb-20 sm:pb-24" style={step(5)}>
          <div className="mb-4 flex justify-center">
            <div
              role="tablist"
              aria-label={t("lp.hero.preview")}
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full border bg-card p-1.5 [scrollbar-width:none]"
            >
              {TABS.map((item) => {
                const active = tab.id === item.id
                const label = t(item.label)
                return (
                  <button
                    key={item.id}
                    role="tab"
                    aria-selected={active}
                    aria-label={label}
                    onClick={() => setTab(item)}
                    className={`relative flex shrink-0 items-center gap-2 rounded-full px-3 py-2 text-xs font-medium transition-colors sm:px-4 ${
                      active ? "text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="hero-tab"
                        transition={{ type: "spring", bounce: 0.2, duration: 0.5 }}
                        className="absolute inset-0 rounded-full bg-primary"
                      />
                    )}
                    <item.icon className="relative size-3.5" />
                    <span className={`relative ${active ? "" : "hidden sm:inline"}`}>{label}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-2xl ring-1 ring-[#17212B]/5">
            <motion.img
              key={tab.id}
              initial={{ opacity: 0, scale: 0.99 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.35 }}
              src={`/screenshots/${tab.id}.png`}
              alt={t("lp.hero.alt", { name: t(tab.label) })}
              className="block h-auto w-full"
            />
          </div>
          <p className="mt-3 text-center text-xs text-muted-foreground">{t("lp.hero.sample")}</p>
        </div>
      </div>
    </section>
  )
}
