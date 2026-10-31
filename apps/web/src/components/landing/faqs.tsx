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
      "Un CRM pour piloter vos relations clients : contacts, entreprises, opportunités, activités et échanges d'équipe au même endroit, avec un tableau de bord qui indique où agir.",
  },
  {
    question: "Mes données sont-elles séparées de celles des autres entreprises ?",
    answer:
      "Oui. Chaque espace est cloisonné : vos collaborateurs voient vos données, et personne d'autre. L'accès se fait par compte personnel avec mot de passe.",
  },
  {
    question: "Puis-je travailler à plusieurs ?",
    answer:
      "Oui. Le propriétaire de l'espace ajoute ses collègues depuis la page Équipe, leur communique un mot de passe provisoire, et peut le réinitialiser ou retirer un accès à tout moment.",
  },
  {
    question: "WhatsApp et l'e-mail sont-ils connectés ?",
    answer:
      "Pas encore. L'Inbox sert aujourd'hui à consigner et suivre les échanges avec vos contacts. La connexion à WhatsApp et à l'e-mail, ainsi que l'assistance par IA avec validation humaine, sont prévues.",
  },
  {
    question: "Où sont stockées mes données ?",
    answer:
      "Dans une base PostgreSQL hébergée avec l'application. Des sauvegardes régulières font partie de la mise en service.",
  },
  {
    question: "Comment démarrer ?",
    answer:
      "Créez votre espace, ajoutez vos premières entreprises et contacts, puis créez une opportunité. Le tableau de bord se remplit automatiquement.",
  },
]

export function Faqs() {
  return (
    <Section id="faqs" className="border-t py-20 sm:py-24">
      <Reveal>
        <SectionHeading
          eyebrow="Questions fréquentes"
          title="Vos questions, nos réponses."
          description="Les réponses aux questions les plus fréquentes."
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