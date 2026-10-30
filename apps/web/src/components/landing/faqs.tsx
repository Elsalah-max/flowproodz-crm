"use client"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion"
import { motion } from "motion/react"

import { Section } from "./section"
import { SectionHeading } from "./section-heading"
import { Reveal } from "./motion"

const faqs = [
  {
    question: "Qu'est-ce que Flowproodz ?",
    answer:
      "Flowproodz est un CRM conversationnel B2B pour suivre vos clients, vos opportunités et les échanges de votre équipe. Il centralise contacts, entreprises, opportunités, activités et conversations sur une seule interface.",
  },
  {
    question: "Cette démo fonctionne-t-elle sans backend ?",
    answer:
      "Oui. La démo tourne entièrement dans votre navigateur : les données sont stockées localement (localStorage) et restaurées au rechargement. Aucun serveur, base de données ou API n’est requis pour l’essayer.",
  },
  {
    question: "Puis-je réinitialiser la démo ?",
    answer:
      "Oui. Depuis Paramètres, le bouton « Réinitialiser la démo » restaure les données de départ fictives. Cette action est irréversible pour la session en cours.",
  },
  {
    question: "Les canaux WhatsApp et e-mail sont-ils connectés ?",
    answer:
      "Non. En démo, WhatsApp et e-mail ne sont pas encore connectés. Les conversations sont simulées localement pour illustrer le flux de travail.",
  },
  {
    question: "Quels modules sont disponibles ?",
    answer:
      "Dashboard, Inbox, Contacts, Entreprises, Opportunités (pipeline), Activités, Équipe et Paramètres (espace, apparence, notifications, données démo, canaux et IA).",
  },
  {
    question: "Flowproodz est-il un produit à acheter ?",
    answer:
      "Non. Il s’agit d’une démonstration locale du service Flowproodz. Les données sont fictives et ne concernent aucun client réel.",
  },
]

export function Faqs() {
  return (
    <Section id="faqs" className="border-t py-20 sm:py-24">
      <Reveal>
        <SectionHeading
          eyebrow="FAQS"
          title="Questions & Réponses"
          description="Tout ce qu’il faut savoir sur Flowproodz et la démo locale."
        />
      </Reveal>

      <Reveal
        variant="scaleIn"
        className="mx-auto mt-16 max-w-4xl"
      >
        <Accordion className="w-full divide-y rounded-3xl border bg-card px-6 sm:px-10">
          {faqs.map((faq, index) => (
            <motion.div
              key={faq.question}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{
                duration: 0.5,
                delay: index * 0.06,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <AccordionItem
                value={`item-${index}`}
                className="border-b-0"
              >
                <AccordionTrigger className="gap-4 py-6 text-left hover:no-underline">
                  <span className="flex items-baseline gap-4">
                    <span className="font-mono text-xs text-muted-foreground/60">
                      {String(index + 1).padStart(2, "0")}
                    </span>

                    <span className="text-base font-medium tracking-tight text-foreground">
                      {faq.question}
                    </span>
                  </span>
                </AccordionTrigger>

                <AccordionContent className="pb-6 pl-9 pr-8 text-sm leading-7 text-muted-foreground">
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          ))}
        </Accordion>
      </Reveal>
    </Section>
  )
}