import { createFileRoute } from "@tanstack/react-router"

import { Analytics } from "@/components/analytics"
import { Cta, Features, ForWho, Steps, Why } from "@/components/landing/features"
import { Faqs } from "@/components/landing/faqs"
import { Footer } from "@/components/landing/footer"
import { Hero } from "@/components/landing/hero"
import { Navbar } from "@/components/landing/navbar"
import { fr } from "@/i18n/fr"

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [{ title: fr["lp.meta.title"] }, { name: "description", content: fr["lp.meta.description"] }],
  }),
  component: HomePage,
})

function HomePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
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
