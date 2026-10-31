import { createFileRoute } from "@tanstack/react-router"
import { Integrations } from "@/components/integrations/integrations"
import { RouteError, RoutePending } from "@/components/crm/kit"
import { getIntegrations } from "@/server/integrations"

export const Route = createFileRoute("/_app/integrations")({
  loader: () => getIntegrations(),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  component: IntegrationsPage,
})

function IntegrationsPage() {
  return <Integrations data={Route.useLoaderData()} />
}
