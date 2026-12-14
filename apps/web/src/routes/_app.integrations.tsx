import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { Integrations } from "@/components/integrations/integrations"
import { RouteError, RoutePending } from "@/components/crm/kit"
import { getIntegrations } from "@/server/integrations"

export const Route = createFileRoute("/_app/integrations")({
  validateSearch: z.object({
    gmail: z.string().optional().catch(undefined),
    meta: z.string().optional().catch(undefined),
    kind: z.string().optional().catch(undefined),
    choice: z.string().optional().catch(undefined),
    gcal: z.string().optional().catch(undefined),
    ga: z.string().optional().catch(undefined),
    kapso: z.string().optional().catch(undefined),
    composio: z.string().optional().catch(undefined),
  }),
  loader: () => getIntegrations(),
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  component: IntegrationsPage,
})

function IntegrationsPage() {
  const search = Route.useSearch()
  return (
    <Integrations
      data={Route.useLoaderData()}
      gmailStatus={search.gmail}
      metaStatus={search.meta}
      metaKind={search.kind}
      metaChoice={search.choice}
      gaStatus={search.ga}
      gaChoiceToken={search.choice}
      kapsoStatus={search.kapso}
      composioStatus={search.composio}
    />
  )
}
