import { createFileRoute } from "@tanstack/react-router"
import { LegalPage } from "@/components/legal/legal-page"
import { useI18n } from "@/i18n"
import { privacy } from "@/lib/legal-content"
import { getLegalInfo } from "@/server/legal"

// Page publique (sans compte) : Politique de confidentialité.
export const Route = createFileRoute("/confidentialite")({
  head: () => ({ meta: [{ title: "Politique de confidentialité — Flowproodz" }] }),
  loader: () => getLegalInfo(),
  component: PrivacyPage,
})

function PrivacyPage() {
  const info = Route.useLoaderData()
  const { lang } = useI18n()
  return <LegalPage doc={privacy(info, lang)} />
}
