import { createFileRoute } from "@tanstack/react-router"

import { ActivitiesPage } from "@/components/admin-pages/_admin.activities.index"

export const Route = createFileRoute("/_app/activities")({
  component: ActivitiesPage,
})
