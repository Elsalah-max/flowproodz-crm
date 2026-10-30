"use client"

import {
  ArrowRight,
  Check,
  Code2,
  ShieldCheck,
  Users,
} from "lucide-react"

import { Section } from "./section"
import { SectionHeading } from "./section-heading"
import { Item, Reveal, Stagger } from "./motion"

const groups = [
  {
    icon: Users,
    title: "Équipe",
    items: [
      "Accès pour votre équipe commerciale",
      "Rôles : administrateur, manager, conseiller",
      "Disponibilité et affectation des conversations",
    ],
  },
  {
    icon: Code2,
    title: "Solution complète",
    items: [
      "Contacts, entreprises, opportunités, activités",
      "Inbox conversationnelle en démo",
      "Pipeline de vente et suivi des tâches",
      "Données stockées sur cet appareil (démo locale)",
    ],
  },
]

export function Pricing() {
  return (
    <Section id="pricing" className="border-t py-20">
      {/* Section Heading */}
      <Reveal>
        <SectionHeading
          eyebrow="Flowproodz"
          title="Essayer Flowproodz en démo"
          description="CRM conversationnel pour suivre vos clients, vos opportunités et vos échanges d'équipe. La démo fonctionne en local sur votre navigateur."
        />
      </Reveal>

      {/* Access Panel */}
      <Reveal variant="scaleIn" className="mx-auto mt-16 max-w-5xl">
        <div className="overflow-hidden rounded-3xl border bg-card shadow-xs">
          <div className="grid lg:grid-cols-12">
            <Reveal
              variant="slideLeft"
              className="relative flex flex-col justify-between bg-foreground p-8 text-background sm:p-10 lg:col-span-5"
            >
              <div
                aria-hidden
                className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-background/5 blur-2xl"
              />

              <div className="relative">
                <span className="inline-flex rounded-full border border-background/20 px-3 py-1 text-xs font-medium text-background/70">
                  Flowproodz · Démo gratuite
                </span>

                <div className="mt-8 flex items-baseline gap-2">
                  <span className="text-6xl font-bold tracking-tight">
                    Gratuit
                  </span>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-background/70">
                  Testez le CRM en démo locale. Aucune donnée client réelle n’est utilisée.
                </p>

                <a
                  href="/dashboard"
                  className="mt-8 inline-flex w-full justify-center gap-2 rounded-md border border-background px-4 py-2 text-sm font-semibold text-background bg-foreground hover:bg-muted"
                >
                  Ouvrir la démo
                  <ArrowRight className="size-4" />
                </a>
              </div>

              <ul className="relative mt-10 space-y-3 border-t border-background/15 pt-6 text-xs text-background/70">
                <li className="flex items-center gap-2.5">
                  <ShieldCheck className="size-4 shrink-0" />
                  Données stockées sur cet appareil uniquement
                </li>
                <li className="flex items-center gap-2.5">
                  <Users className="size-4 shrink-0" />
                  Réinitialisation de la démo depuis Paramètres
                </li>
              </ul>
            </Reveal>

            {/* Features */}
            <Reveal
              variant="slideRight"
              className="p-8 sm:p-10 lg:col-span-7"
            >
              <h3 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                Ce qui est inclus dans la démo
              </h3>

              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Explorez les modules de Flowproodz sans configuration de serveur.
              </p>

              {/* Feature Groups */}
              <Stagger
                delay={0.05}
                className="mt-8 grid gap-8 sm:grid-cols-2"
              >
                {groups.map((group) => {
                  const Icon = group.icon

                  return (
                    <Item key={group.title}>
                      <div>
                        <div className="flex items-center gap-2">
                          <div className="flex size-7 items-center justify-center rounded-lg border bg-muted/40">
                            <Icon className="size-3.5 text-muted-foreground" />
                          </div>

                          <h4 className="text-sm font-semibold text-foreground">
                            {group.title}
                          </h4>
                        </div>

                        <ul className="mt-4 space-y-2.5">
                          {group.items.map((item) => (
                            <li
                              key={item}
                              className="flex items-start gap-2.5"
                            >
                              <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />

                              <span className="text-xs text-foreground/80">
                                {item}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </Item>
                  )
                })}
              </Stagger>
            </Reveal>
          </div>
        </div>
      </Reveal>
    </Section>
  )
}
