import { Outlet, createFileRoute, redirect } from "@tanstack/react-router"
import { AppShell } from "@/components/crm/app-shell"
import { RouteError, RoutePending } from "@/components/crm/kit"
import { getSession } from "@/server/session"

export const Route = createFileRoute("/_app")({
  // Zone connectée : rendue dans le navigateur (dates et « aujourd'hui » dans le fuseau de l'utilisateur).
  ssr: false,
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: "/login" })
    return { session }
  },
  component: AppLayout,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
})

function AppLayout() {
  const { session } = Route.useRouteContext()
  return (
    <AppShell session={session}>
      <Outlet />
    </AppShell>
  )
}
