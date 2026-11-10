import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion"
import { motion } from "motion/react"

import { useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { Section } from "./section"
import { SectionHeading } from "./section-heading"
import { Reveal } from "./motion"

const FAQS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

export function Faqs() {
  const t = useT()
  return (
    <Section id="faqs" className="border-t py-20 sm:py-24">
      <Reveal>
        <SectionHeading eyebrow={t("lp.faq.eyebrow")} title={t("lp.faq.title")} />
      </Reveal>

      <Reveal
        variant="scaleIn"
        className="mx-auto mt-16 max-w-4xl"
      >
        <Accordion className="w-full divide-y rounded-3xl border bg-card px-6 sm:px-10">
          {FAQS.map((n, index) => (
            <motion.div
              key={n}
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
                      {t(`lp.faq.q${n}` as TKey)}
                    </span>
                  </span>
                </AccordionTrigger>

                <AccordionContent className="pb-6 pl-9 pr-8 text-sm leading-7 text-muted-foreground">
                  {t(`lp.faq.a${n}` as TKey)}
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          ))}
        </Accordion>
      </Reveal>
    </Section>
  )
}
