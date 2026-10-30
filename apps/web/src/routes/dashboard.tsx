import { createFileRoute } from "@tanstack/react-router"

import { DashboardPage } from "@/components/admin-pages/_admin.dashboard"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/dashboard")({
  component: () => (
    <AppShell>
      <DashboardPage />
    </AppShell>
  ),
})
