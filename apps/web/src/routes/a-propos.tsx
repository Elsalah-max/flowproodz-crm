import { createFileRoute } from "@tanstack/react-router"
import { LegalPage } from "@/components/legal/legal-page"
import { useI18n } from "@/i18n"
import type { LegalDoc, LegalInfo } from "@/lib/legal-content"
import { getLegalInfo } from "@/server/legal"

// Page publique : qui édite Flowproodz et comment le contacter (les agents et les clients s'en servent pour vérifier l'entreprise).
export const Route = createFileRoute("/a-propos")({
  head: () => ({
    meta: [
      { title: "À propos et contact — Flowproodz" },
      { name: "description", content: "Flowproodz est un CRM développé et exploité par SOCIETE PROODZ, agence de transformation digitale. Qui nous sommes et comment nous contacter." },
    ],
    links: [{ rel: "canonical", href: "https://flowproodz.com/a-propos" }],
  }),
  loader: () => getLegalInfo(),
  component: AboutPage,
})

function about(i: LegalInfo, fr: boolean): LegalDoc {
  const contact = [`${fr ? "E-mail" : "E-mail"} : ${i.email}`, i.address ? `${fr ? "Adresse" : "Address"} : ${i.address}` : null, i.taxId ? `${fr ? "Matricule fiscal" : "Tax ID"} : ${i.taxId}` : null].filter(
    (x): x is string => !!x,
  )
  return fr
    ? {
        title: "À propos de Flowproodz",
        intro: "Flowproodz est un CRM pensé pour les petites et moyennes entreprises : suivre ses prospects et ses clients du premier contact jusqu'au paiement.",
        blocks: [
          { h: "Qui sommes-nous", p: ["Flowproodz est développé et exploité par SOCIETE PROODZ, agence de transformation digitale. Nous l'utilisons nous-mêmes chaque jour pour notre propre activité commerciale."] },
          {
            h: "Ce que fait Flowproodz",
            list: [
              "Contacts, entreprises et opportunités commerciales dans un seul outil.",
              "Devis et factures, paiements en ligne, dépenses et bénéfice mois par mois.",
              "Échanges e-mail et WhatsApp centralisés.",
              "En option, un Agent IA qui répond aux clients et aide l'équipe à suivre ses ventes.",
            ],
          },
          { h: "Contact", id: "contact", p: ["Pour une question, une démonstration ou un problème : écrivez-nous, nous répondons sous un jour ouvré."], list: contact },
        ],
      }
    : {
        title: "About Flowproodz",
        intro: "Flowproodz is a CRM built for small and medium businesses: follow your leads and clients from the first contact to the payment.",
        blocks: [
          { h: "Who we are", p: ["Flowproodz is developed and operated by SOCIETE PROODZ, a digital transformation agency. We use it every day for our own sales."] },
          {
            h: "What Flowproodz does",
            list: [
              "Contacts, companies and deals in one tool.",
              "Quotes and invoices, online payments, expenses and profit month by month.",
              "E-mail and WhatsApp conversations in one place.",
              "Optionally, an AI Agent that answers clients and helps the team follow its sales.",
            ],
          },
          { h: "Contact", id: "contact", p: ["For a question, a demo or a problem: write to us, we answer within one business day."], list: contact },
        ],
      }
}

function AboutPage() {
  const info = Route.useLoaderData()
  const { lang } = useI18n()
  return <LegalPage doc={about(info, lang !== "en")} />
}
