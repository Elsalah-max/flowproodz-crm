import { createFileRoute } from "@tanstack/react-router"

import { ContactDetailsPage } from "@/components/admin-pages/_admin.contacts.$contactId"

export const Route = createFileRoute("/_app/contacts/$contactId")({
  component: ContactDetailsPage,
})
