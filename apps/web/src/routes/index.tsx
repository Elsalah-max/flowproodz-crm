import { createFileRoute } from "@tanstack/react-router"
import { useEffect } from "react"

import { Analytics } from "@/components/analytics"
import { Cta, Features, ForWho, Steps, Why } from "@/components/landing/features"
import { Faqs } from "@/components/landing/faqs"
import { Footer } from "@/components/landing/footer"
import { Hero } from "@/components/landing/hero"
import { Navbar } from "@/components/landing/navbar"
import { fr } from "@/i18n/fr"

// Profils officiels (réseaux sociaux, annuaires) : ils prouvent aux agents que c'est la même entreprise.
// N'ajouter QUE des adresses réelles appartenant à Flowproodz ou PROODZ.
const SAME_AS: string[] = ["https://www.facebook.com/profile.php?id=61578354071155", "https://www.linkedin.com/company/111124097/", "https://www.instagram.com/pro.odz/", "https://www.google.com/search?kgmid=/g/11z42h9sgj"]

const SITE = "https://flowproodz.com"
const ORG_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE}/#organization`,
      name: "Flowproodz",
      url: `${SITE}/`,
      logo: `${SITE}/logo512.png`,
      description: fr["lp.meta.description"],
      email: "contact@proodz.com",
      contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: "contact@proodz.com", url: `${SITE}/a-propos#contact`, availableLanguage: ["fr", "en"] },
      parentOrganization: { "@type": "Organization", name: "SOCIETE PROODZ" },
      ...(SAME_AS.length ? { sameAs: SAME_AS } : {}),
    },
    {
      "@type": "WebSite",
      "@id": `${SITE}/#website`,
      url: `${SITE}/`,
      name: "Flowproodz",
      publisher: { "@id": `${SITE}/#organization` },
      inLanguage: "fr",
    },
    {
      "@type": "WebPage",
      "@id": `${SITE}/#webpage`,
      url: `${SITE}/`,
      name: fr["lp.meta.title"],
      description: fr["lp.meta.description"],
      isPartOf: { "@id": `${SITE}/#website` },
      about: { "@id": `${SITE}/#software` },
      inLanguage: "fr",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE}/#software`,
      name: "Flowproodz",
      url: `${SITE}/`,
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "CRM",
      operatingSystem: "Web",
      description: fr["lp.meta.description"],
      publisher: { "@id": `${SITE}/#organization` },
      featureList: [
        "Contacts, entreprises et opportunités",
        "Devis et factures en dinars, paiement en ligne",
        "Dépenses et bénéfice mois par mois",
        "E-mail et WhatsApp centralisés",
        "Agent IA en option",
      ],
    },
  ],
}

// Outils proposés aux agents qui naviguent dans le navigateur (WebMCP) : lecture seule, aucune donnée client.
type ModelContext = { registerTool?: (tool: { name: string; description: string; inputSchema: object; execute: (input: unknown) => Promise<unknown> }) => unknown }
const text = (t: string) => ({ content: [{ type: "text", text: t }] })
function registerWebMcpTools() {
  const mc = (navigator as Navigator & { modelContext?: ModelContext }).modelContext
  if (!mc?.registerTool) return
  try {
    mc.registerTool({
      name: "flowproodz_overview",
      description: "Présentation de Flowproodz : ce que fait le CRM, pour qui, et les pages utiles (inscription, contact, documentation API).",
      inputSchema: { type: "object", properties: {} },
      execute: async () =>
        text(
          [
            `${fr["lp.meta.title"]}.`,
            fr["lp.meta.description"],
            `Créer un compte : ${SITE}/signup`,
            `À propos et contact : ${SITE}/a-propos (contact@proodz.com)`,
            `Documentation API : ${SITE}/docs/api — serveur MCP : ${SITE}/api/mcp`,
          ].join("\n"),
        ),
    })
    mc.registerTool({
      name: "flowproodz_open_signup",
      description: "Ouvre la page d'inscription de Flowproodz pour créer un compte.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => {
        window.location.assign("/signup")
        return text("Page d'inscription ouverte.")
      },
    })
  } catch {
    // API expérimentale : son absence ou une erreur ne doit jamais gêner la page.
  }
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [{ title: fr["lp.meta.title"] }, { name: "description", content: fr["lp.meta.description"] }],
    links: [{ rel: "canonical", href: "https://flowproodz.com/" }],
  }),
  component: HomePage,
})

function HomePage() {
  useEffect(() => {
    registerWebMcpTools()
  }, [])
  return (
    <div className="min-h-screen bg-background text-foreground">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ORG_JSON_LD) }} />
      <Navbar />
      <main>
        <Hero />
        <Why />
        <Features />
        <ForWho />
        <Steps />
        <Faqs />
        <Cta />
      </main>
      <Footer />
      <Analytics />
    </div>
  )
}
