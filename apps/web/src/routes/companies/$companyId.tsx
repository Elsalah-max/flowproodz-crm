import { createFileRoute } from "@tanstack/react-router"

import { CompanyDetailsPage } from "@/components/admin-pages/_admin.companies.$companyId"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/companies/$companyId")({
  component: () => (
    <AppShell>
      <CompanyDetailsPage />
    </AppShell>
  ),
})
