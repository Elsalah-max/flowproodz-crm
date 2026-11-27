import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { Integrations } from "@/components/integrations/integrations"
import { RouteError, RoutePending } from "@/components/crm/kit"
import { getIntegrations } from "@/server/integrations"

export const Route = createFileRoute("/_app/integrations")({
  validateSearch: z.object({ gmail: z.string().optional(), meta: z.string().optional(), kind: z.string().optional(), choice: z.string().optional(), gcal: z.string().optional(), ga: z.string().optional() }),
  loader: () => getIntegrations(),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  component: IntegrationsPage,
})

function IntegrationsPage() {
  const search = Route.useSearch()
  return <Integrations data={Route.useLoaderData()} gmailStatus={search.gmail} metaStatus={search.meta} metaKind={search.kind} metaChoice={search.choice} gaStatus={search.ga} gaChoiceToken={search.choice} />
}
