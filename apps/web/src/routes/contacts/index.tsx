import { createFileRoute } from "@tanstack/react-router"

import { ContactsPage } from "@/components/admin-pages/_admin.contacts.index"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/contacts/")({
  component: () => (
    <AppShell>
      <ContactsPage />
    </AppShell>
  ),
})
