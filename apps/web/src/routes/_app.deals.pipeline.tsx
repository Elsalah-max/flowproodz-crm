import { createFileRoute } from "@tanstack/react-router"

import { DealsPipelinePage } from "@/components/admin-pages/_admin.deals.pipeline"

export const Route = createFileRoute("/_app/deals/pipeline")({
  component: DealsPipelinePage,
})
