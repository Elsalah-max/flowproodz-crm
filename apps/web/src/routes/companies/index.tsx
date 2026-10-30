import { createFileRoute } from "@tanstack/react-router"

import { CompaniesPage } from "@/components/admin-pages/_admin.companies.index"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/companies/")({
  component: () => (
    <AppShell>
      <CompaniesPage />
    </AppShell>
  ),
})
