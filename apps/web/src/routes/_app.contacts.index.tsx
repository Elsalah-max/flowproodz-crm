import { createFileRoute } from "@tanstack/react-router"

import { ContactsPage } from "@/components/admin-pages/_admin.contacts.index"

export const Route = createFileRoute("/_app/contacts/")({
  component: ContactsPage,
})
