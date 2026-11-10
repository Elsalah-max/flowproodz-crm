import { createFileRoute, redirect } from "@tanstack/react-router"
import { z } from "zod"
import { AuthPage } from "@/components/auth/auth-page"
import { getSession, getSignupStatus, signOut } from "@/server/session"

export const Route = createFileRoute("/login")({
  validateSearch: z.object({ error: z.string().optional() }),
  beforeLoad: async () => {
    const session = await getSession()
    // Un visiteur qui sort de la démo veut créer son vrai compte (ou se connecter) : la session de démo est fermée.
    if (session?.demo) await signOut()
    else if (session) throw redirect({ to: "/dashboard" })
  },
  loader: () => getSignupStatus(),
  component: LoginPage,
})

function LoginPage() {
  const { error } = Route.useSearch()
  return <AuthPage signup={Route.useLoaderData()} initialMode="login" urlError={error} />
}
