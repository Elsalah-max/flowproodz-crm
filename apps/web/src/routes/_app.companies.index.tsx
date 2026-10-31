import { createFileRoute } from "@tanstack/react-router"

import { CompaniesPage } from "@/components/admin-pages/_admin.companies.index"

export const Route = createFileRoute("/_app/companies/")({
  component: CompaniesPage,
})
