import { createFileRoute } from "@tanstack/react-router"

import { ContactDetailsPage } from "@/components/admin-pages/_admin.contacts.$contactId"
import { AppShell } from "@/components/app-shell"

export const Route = createFileRoute("/contacts/$contactId")({
  component: () => (
    <AppShell>
      <ContactDetailsPage />
    </AppShell>
  ),
})
