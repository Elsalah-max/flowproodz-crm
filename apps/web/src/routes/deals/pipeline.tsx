import { createFileRoute } from "@tanstack/react-router"

import { DealsPipelinePage } from "@/components/admin-pages/_admin.deals.pipeline"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/deals/pipeline")({
  component: () => (
    <AppShell>
      <DealsPipelinePage />
    </AppShell>
  ),
})
