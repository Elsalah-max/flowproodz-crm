import { createFileRoute, redirect } from "@tanstack/react-router"
import { z } from "zod"
import { AuthPage } from "@/components/auth/auth-page"
import { getSession, getSignupStatus } from "@/server/session"

export const Route = createFileRoute("/signup")({
  validateSearch: z.object({ error: z.string().optional() }),
  beforeLoad: async () => {
    if (await getSession()) throw redirect({ to: "/dashboard" })
  },
  loader: () => getSignupStatus(),
  component: SignupPage,
})

function SignupPage() {
  const { error } = Route.useSearch()
  return <AuthPage signup={Route.useLoaderData()} initialMode="register" urlError={error} />
}
