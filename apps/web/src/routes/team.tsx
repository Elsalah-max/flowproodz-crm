import { createFileRoute } from "@tanstack/react-router"

import { TeamPage } from "@/components/admin-pages/_admin.team"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/team")({
  component: () => (
    <AppShell>
      <TeamPage />
    </AppShell>
  ),
})
