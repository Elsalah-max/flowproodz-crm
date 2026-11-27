import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"

import { SettingsPage } from "@/components/admin-pages/_admin.settings"

export const Route = createFileRoute("/_app/settings")({
  validateSearch: z.object({ section: z.enum(["profile", "security", "appearance", "workspace", "data", "journal"]).optional().catch(undefined) }),
  component: SettingsPage,
})
