import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { Integrations } from "@/components/integrations/integrations"
import { RouteError, RoutePending } from "@/components/crm/kit"
import { getIntegrations } from "@/server/integrations"

export const Route = createFileRoute("/_app/integrations")({
  validateSearch: z.object({ gmail: z.string().optional(), meta: z.string().optional(), kind: z.string().optional() }),
  loader: () => getIntegrations(),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  component: IntegrationsPage,
})

function IntegrationsPage() {
  return <Integrations data={Route.useLoaderData()} gmailStatus={Route.useSearch().gmail} metaStatus={Route.useSearch().meta} metaKind={Route.useSearch().kind} />
}
