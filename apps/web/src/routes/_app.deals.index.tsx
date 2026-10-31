import { createFileRoute } from "@tanstack/react-router"

import { DealsPage } from "@/components/admin-pages/_admin.deals.index"

export const Route = createFileRoute("/_app/deals/")({
  component: DealsPage,
})
