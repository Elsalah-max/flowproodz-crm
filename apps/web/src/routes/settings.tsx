import { createFileRoute } from "@tanstack/react-router"

import { SettingsPage } from "@/components/admin-pages/_admin.settings"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/settings")({
  component: () => (
    <AppShell>
      <SettingsPage />
    </AppShell>
  ),
})
