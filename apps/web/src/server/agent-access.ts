import { eq } from "drizzle-orm"
import { db } from "@/db"
import { organization } from "@/db/schema"

// ACCÈS À L'AGENT : fonctions ordinaires (aucune createServerFn ici) partagées par les écrans serveur qui vérifient
// l'accès à un espace. Utilisées uniquement depuis des handlers : le navigateur ne les voit jamais.

export type AgentSession = {
  organizationId: string
  organizationName: string
  userId: string
  role: string
  plan: string
  demo: boolean
  mailLang: "fr" | "en"
  platformAdmin: boolean
  adminFor?: boolean
}

type Ctx = { session: AgentSession }
const sessionOf = (context: unknown) => (context as Ctx).session

/** Espace visé : le sien, ou celui d'un client quand l'administrateur de la plateforme forme son Agent pour lui. */
export async function target(context: unknown, org?: string): Promise<AgentSession> {
  const s = sessionOf(context)
  if (!org || org === s.organizationId) return s
  if (!s.platformAdmin) throw new Error("Accès réservé à l'administrateur de la plateforme.")
  const [o] = await db.select({ id: organization.id, name: organization.name }).from(organization).where(eq(organization.id, org)).limit(1)
  if (!o) throw new Error("Client introuvable")
  return { ...s, organizationId: o.id, organizationName: o.name, role: "owner", plan: "ia", demo: false, adminFor: true }
}

/** Agent réservé au pack Agent ; la démo le montre aussi. */
export const hasAccess = (s: AgentSession) => s.plan === "ia" || s.demo
export const canEdit = (s: AgentSession) => hasAccess(s) && (s.role === "owner" || s.demo)

export function assertEdit(s: AgentSession) {
  if (!hasAccess(s)) throw new Error("L'Agent est inclus dans le pack Agent.")
  if (!canEdit(s)) throw new Error("Seul le propriétaire de l'espace peut former l'Agent.")
}
