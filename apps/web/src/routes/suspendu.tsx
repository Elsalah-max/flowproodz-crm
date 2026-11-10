import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { MailIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { AuthCard } from "@/components/auth/auth-card"
import { formatDate } from "@/lib/format"
import { useT } from "@/i18n"
import { getSession, getSupportContact, signOut } from "@/server/session"
import { PaySubscriptionButton } from "@/components/billing/pay-subscription"

/** Espace dont l'abonnement n'est pas payé : les données sont conservées, l'accès au CRM est fermé. */
export const Route = createFileRoute("/suspendu")({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: "/login" })
    if (session.subscription.state !== "suspended" || session.platformAdmin) throw redirect({ to: "/dashboard" })
    return { session }
  },
  loader: () => getSupportContact(),
  component: SuspendedPage,
})

function SuspendedPage() {
  const t = useT()
  const navigate = useNavigate()
  const { session } = Route.useRouteContext()
  const { email } = Route.useLoaderData()
  const sub = session.subscription
  return (
    <AuthCard title={t("susp.title")} subtitle={session.organizationName}>
      <p className="text-sm">
        {sub.manual || !sub.paidUntil ? t("susp.textManual") : t("susp.text", { date: formatDate(sub.paidUntil) })}
      </p>
      <p className="rounded-lg bg-muted px-3 py-2 text-sm">{t("susp.kept")}</p>
      {session.role === "owner" && <PaySubscriptionButton size="lg" />}
      <Button nativeButton={false} render={<a href={`mailto:${email}`} />}>
        <MailIcon /> {t("susp.contact", { email })}
      </Button>
      <Button
        variant="outline"
        onClick={async () => {
          await signOut()
          await navigate({ to: "/login" })
        }}
      >
        {t("susp.logout")}
      </Button>
    </AuthCard>
  )
}
