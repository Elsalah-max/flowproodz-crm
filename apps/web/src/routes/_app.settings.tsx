import { createFileRoute } from "@tanstack/react-router"

import { SettingsPage } from "@/components/admin-pages/_admin.settings"

export const Route = createFileRoute("/_app/settings")({
  component: SettingsPage,
})
