import { createFileRoute } from "@tanstack/react-router"

import { Analytics } from "@/components/analytics"
import { Cta, Features, ForWho, Steps, Why } from "@/components/landing/features"
import { Faqs } from "@/components/landing/faqs"
import { Footer } from "@/components/landing/footer"
import { Hero } from "@/components/landing/hero"
import { Navbar } from "@/components/landing/navbar"
import { fr } from "@/i18n/fr"

const ORG_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://flowproodz.com/#organization",
      name: "Flowproodz",
      url: "https://flowproodz.com/",
      logo: "https://flowproodz.com/brand/logo-white.png",
      description: fr["lp.meta.description"],
      email: "flowproodz@gmail.com",
      parentOrganization: { "@type": "Organization", name: "PROODZ" },
    },
    {
      "@type": "WebSite",
      "@id": "https://flowproodz.com/#website",
      url: "https://flowproodz.com/",
      name: "Flowproodz",
      publisher: { "@id": "https://flowproodz.com/#organization" },
      inLanguage: "fr",
    },
  ],
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [{ title: fr["lp.meta.title"] }, { name: "description", content: fr["lp.meta.description"] }],
    links: [{ rel: "canonical", href: "https://flowproodz.com/" }],
  }),
  component: HomePage,
})

function HomePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* eslint-disable-next-line react/no-danger -- JSON-LD statique, aucune donnée utilisateur */}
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
