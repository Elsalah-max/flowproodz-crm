import { createFileRoute } from "@tanstack/react-router"

import { DealsPage } from "@/components/admin-pages/_admin.deals.index"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/deals/")({
  component: () => (
    <AppShell>
      <DealsPage />
    </AppShell>
  ),
})
