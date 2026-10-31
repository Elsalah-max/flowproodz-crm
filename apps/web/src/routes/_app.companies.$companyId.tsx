import { createFileRoute } from "@tanstack/react-router"

import { CompanyDetailsPage } from "@/components/admin-pages/_admin.companies.$companyId"

export const Route = createFileRoute("/_app/companies/$companyId")({
  component: CompanyDetailsPage,
})
