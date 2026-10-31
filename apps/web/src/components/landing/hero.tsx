import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { motion } from "motion/react"
import { ArrowRight, CalendarCheck, Handshake, LayoutDashboard, Mail, Users } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import { HeroBackground } from "./hero-background"
import { pressable, step } from "./motion"

const TABS = [
  { id: "dashboard", label: "Tableau de bord", icon: LayoutDashboard },
  { id: "pipeline", label: "Pipeline", icon: Handshake },
  { id: "contacts", label: "Contacts", icon: Users },
  { id: "activities", label: "Activités", icon: CalendarCheck },
  { id: "inbox", label: "Inbox", icon: Mail },
]

export function Hero() {
  const [tab, setTab] = useState(TABS[0]!)

  return (
    <section id="accueil" className="relative isolate overflow-hidden">
      <HeroBackground />
      <div className="mx-auto max-w-7xl px-4 pt-20 sm:px-6 sm:pt-28 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p
            className="hero-in mb-5 inline-flex items-center gap-2 rounded-full border bg-card px-3.5 py-1 text-xs font-medium text-muted-foreground"
            style={step(0)}
          >
            <span className="size-2 rounded-full bg-[#F6C945]" />
            CRM pour les équipes commerciales
          </p>
          <h1
            className="hero-in text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-[#101B3D] sm:text-5xl lg:text-6xl dark:text-white"
            style={step(1)}
          >
            Pilotez chaque conversation.
            <br />
            <span className="text-primary">Ne ratez plus aucune opportunité.</span>
          </h1>
          <p
            className="hero-in mx-auto mt-6 max-w-2xl text-pretty text-base leading-7 text-muted-foreground sm:text-lg"
            style={step(2)}
          >
            Flowproodz rassemble vos contacts, vos entreprises, vos opportunités et vos échanges dans une interface
            claire. Votre équipe sait toujours qui relancer, quand, et où en est chaque affaire.
          </p>
          <div className="hero-in mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row" style={step(3)}>
            <motion.div {...pressable}>
              <Link to="/login" className={`${buttonVariants({ size: "lg" })} h-11 gap-2 px-6`}>
                Créer mon espace
                <ArrowRight className="size-4" />
              </Link>
            </motion.div>
            <motion.div {...pressable}>
              <a href="#fonctionnalites" className={`${buttonVariants({ size: "lg", variant: "outline" })} h-11 px-6`}>
                Découvrir les fonctionnalités
              </a>
            </motion.div>
          </div>
        </div>

        <div className="hero-in mx-auto mt-14 max-w-6xl pb-20 sm:pb-24" style={step(5)}>
          <div className="mb-4 flex justify-center">
            <div
              role="tablist"
              aria-label="Aperçu du produit"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full border bg-card p-1.5 [scrollbar-width:none]"
            >
              {TABS.map((t) => {
                const active = tab.id === t.id
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={active}
                    aria-label={t.label}
                    onClick={() => setTab(t)}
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
                    <t.icon className="relative size-3.5" />
                    <span className={`relative ${active ? "" : "hidden sm:inline"}`}>{t.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-2xl ring-1 ring-[#101B3D]/5">
            <motion.img
              key={tab.id}
              initial={{ opacity: 0, scale: 0.99 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.35 }}
              src={`/screenshots/${tab.id}.png`}
              alt={`Capture de Flowproodz : ${tab.label}`}
              className="block h-auto w-full"
            />
          </div>
          <p className="mt-3 text-center text-xs text-muted-foreground">Captures réalisées avec des données d'exemple.</p>
        </div>
      </div>
    </section>
  )
}
