import { createFileRoute } from "@tanstack/react-router"

import { ActivitiesPage } from "@/components/admin-pages/_admin.activities.index"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/activities/")({
  component: () => (
    <AppShell>
      <ActivitiesPage />
    </AppShell>
  ),
})
