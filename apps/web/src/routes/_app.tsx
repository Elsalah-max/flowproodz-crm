import { Outlet, createFileRoute, redirect } from "@tanstack/react-router"
import { AlertTriangleIcon, ChevronDownIcon, SparklesIcon } from "lucide-react"
import { toast } from "@/components/toast"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"

import { RouteError, RoutePending } from "@/components/crm/kit"
import { AppHeader } from "@/components/app-header"
import { AppSidebar } from "@/components/app-sidebar"
import { SidebarInset, SidebarProvider } from "@workspace/ui/components/sidebar"
import { formatDate, setFormatCurrency } from "@/lib/format"
import { useT } from "@/i18n"
import { PaySubscriptionButton } from "@/components/billing/pay-subscription"
import { getSession } from "@/server/session"

export const Route = createFileRoute("/_app")({
  // Zone connectée : rendue dans le navigateur (dates et « aujourd'hui » dans le fuseau de l'utilisateur).
  ssr: false,
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: "/login" })
    if (session.subscription.state === "suspended" && !session.platformAdmin) throw redirect({ to: "/suspendu" })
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
        <SubscriptionBanner />
        <DemoBanner />
        {/* min-w-0 sur les enfants des grilles : un tableau large défile dans sa carte au lieu d'élargir la page. */}
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 [&_.grid>*]:min-w-0">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}

/** Espace de démonstration : données fictives, effacées après 24 h. */
function DemoBanner() {
  const t = useT()
  const { session } = Route.useRouteContext()
  if (!session.demo) return null
  return (
    <div role="status" data-testid="demo-banner" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-primary/10 px-4 py-2 text-sm">
      <SparklesIcon className="size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">{t("demo.banner")}</span>
      <GetAccessMenu />
    </div>
  )
}

const ACCESS_EMAIL = "flowproodz@gmail.com"
const ACCESS_SUBJECT = "Accès Flowproodz CRM"

/**
 * « Demander mon accès » : un simple lien mailto ne fait rien sur un ordinateur sans
 * application e-mail (cas fréquent : Gmail dans le navigateur). On propose donc Gmail web,
 * l'application e-mail, ou de copier l'adresse.
 */
function GetAccessMenu() {
  const t = useT()
  const subject = encodeURIComponent(ACCESS_SUBJECT)
  const open = (url: string) => window.open(url, "_blank", "noopener")
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid="demo-get-access"
        className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
      >
        {t("demo.getAccess")}
        <ChevronDownIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuItem onClick={() => open(`https://mail.google.com/mail/?view=cm&fs=1&to=${ACCESS_EMAIL}&su=${subject}`)}>
          {t("demo.access.gmail")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => { window.location.href = `mailto:${ACCESS_EMAIL}?subject=${subject}` }}>
          {t("demo.access.app")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            navigator.clipboard?.writeText(ACCESS_EMAIL).then(() => toast.ok(t("demo.access.copied"))).catch(() => {})
          }}
        >
          {t("demo.access.copy", { email: ACCESS_EMAIL })}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Fin d'abonnement proche (3 jours) ou dépassée (délai de 2 jours avant la coupure). */
function SubscriptionBanner() {
  const t = useT()
  const { session } = Route.useRouteContext()
  const sub = session.subscription
  if (session.platformAdmin || !sub.paidUntil || !sub.cutoff) return null
  if (sub.state !== "expiring" && sub.state !== "grace") return null
  const grace = sub.state === "grace"
  return (
    <div
      role="status"
      className={`flex items-start gap-2 border-b px-4 py-2 text-sm ${grace ? "bg-destructive/10 text-destructive" : "bg-amber-50 text-amber-800"}`}
    >
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
      <span className="flex-1">{grace ? t("sub.banner.grace", { date: formatDate(sub.cutoff) }) : t("sub.banner.expiring", { date: formatDate(sub.paidUntil) })}</span>
      {session.role === "owner" && <PaySubscriptionButton />}
    </div>
  )
}
