import { createFileRoute } from "@tanstack/react-router"

import { TeamPage } from "@/components/admin-pages/_admin.team"

export const Route = createFileRoute("/_app/team")({
  component: TeamPage,
})
