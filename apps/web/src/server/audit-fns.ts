import { createServerFn } from "@tanstack/react-start"
import { getAuditState, startAudit } from "./agent-audit"
import { authed } from "./session"

// Audit de fiabilité de l'Agent (écran Réglages) : lecture pour l'équipe, lancement par le propriétaire. Pack Agent.

type Ctx = { session: { organizationId: string; userId: string; role: string; plan: string; demo: boolean } }
const sessionOf = (context: unknown) => (context as Ctx).session

export const getAgentAudit = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const s = sessionOf(context)
    if (s.plan !== "ia" && !s.demo) return { access: false as const, canRun: false, state: null }
    return { access: true as const, canRun: s.role === "owner" && !s.demo, state: await getAuditState(s.organizationId) }
  })

export const startAgentAudit = createServerFn({ method: "POST" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const s = sessionOf(context)
    if (s.plan !== "ia" && !s.demo) throw new Error("L'Agent est inclus dans le pack Agent.")
    if (s.demo) throw new Error("Indisponible dans la démo. Demandez votre accès pour utiliser cette fonction.")
    if (s.role !== "owner") throw new Error("Seul le propriétaire de l'espace peut lancer l'audit.")
    return startAudit(s.organizationId, s.userId)
  })
