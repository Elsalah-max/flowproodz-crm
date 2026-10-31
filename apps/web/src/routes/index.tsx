import { createFileRoute } from "@tanstack/react-router"

import { Analytics } from "@/components/analytics"
import { Cta, Features, Steps } from "@/components/landing/features"
import { Faqs } from "@/components/landing/faqs"
import { Footer } from "@/components/landing/footer"
import { Hero } from "@/components/landing/hero"
import { Navbar } from "@/components/landing/navbar"

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Flowproodz, le CRM qui pilote vos conversations clients" },
      {
        name: "description",
        content: "Contacts, entreprises, opportunités, activités et échanges d'équipe dans un CRM simple et fluide.",
      },
    ],
  }),
  component: HomePage,
})

function HomePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main>
        <Hero />
        <Features />
        <Steps />
        <Faqs />
        <Cta />
      </main>
      <Footer />
      <Analytics />
    </div>
  )
}
