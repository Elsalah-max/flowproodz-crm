import { Outlet, createFileRoute, redirect } from "@tanstack/react-router"

import { RouteError, RoutePending } from "@/components/crm/kit"
import { AppHeader } from "@/components/app-header"
import { AppSidebar } from "@/components/app-sidebar"
import { SidebarInset, SidebarProvider } from "@workspace/ui/components/sidebar"
import { setFormatCurrency } from "@/lib/format"
import { getSession } from "@/server/session"

export const Route = createFileRoute("/_app")({
  // Zone connectée : rendue dans le navigateur (dates et « aujourd'hui » dans le fuseau de l'utilisateur).
  ssr: false,
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: "/login" })
    setFormatCurrency(session.currency)
    return { session }
  },
  component: AppLayout,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
})

function AppLayout() {
  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <AppSidebar />
      <SidebarInset className="overflow-hidden">
        <AppHeader />
        {/* min-w-0 sur les enfants des grilles : un tableau large défile dans sa carte au lieu d'élargir la page. */}
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 [&_.grid>*]:min-w-0">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
