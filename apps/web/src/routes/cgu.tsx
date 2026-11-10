import { createFileRoute } from "@tanstack/react-router"
import { LegalPage } from "@/components/legal/legal-page"
import { useI18n } from "@/i18n"
import { terms } from "@/lib/legal-content"
import { getLegalInfo } from "@/server/legal"

// Page publique (sans compte) : Conditions générales d'utilisation.
export const Route = createFileRoute("/cgu")({
  head: () => ({ meta: [{ title: "Conditions générales d'utilisation — Flowproodz" }] }),
  loader: () => getLegalInfo(),
  component: CguPage,
})

function CguPage() {
  const info = Route.useLoaderData()
  const { lang } = useI18n()
  return <LegalPage doc={terms(info, lang)} />
}
