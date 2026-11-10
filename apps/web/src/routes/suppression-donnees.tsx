import { createFileRoute } from "@tanstack/react-router"
import { LegalPage } from "@/components/legal/legal-page"
import { useI18n } from "@/i18n"
import { deletion } from "@/lib/legal-content"
import { getLegalInfo } from "@/server/legal"

// Page publique (sans compte) : Suppression de vos données.
export const Route = createFileRoute("/suppression-donnees")({
  head: () => ({ meta: [{ title: "Suppression de vos données — Flowproodz" }] }),
  loader: () => getLegalInfo(),
  component: DeletionPage,
})

function DeletionPage() {
  const info = Route.useLoaderData()
  const { lang } = useI18n()
  return <LegalPage doc={deletion(info, lang)} />
}
