import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { eq, like } from "drizzle-orm"
import { db } from "@/db"
import { member, organization, user } from "@/db/schema"
import { auth } from "./auth"
import { DEMO_DOMAIN, demoQuotaReached, seedDemo } from "./demo"
import { newId } from "./util"

// 3 démos par adresse IP et par heure (mémoire du processus) ; plafond global dans demoQuotaReached.
const byIp = new Map<string, number[]>()

/** Crée un espace de démonstration rempli de données fictives et y connecte le visiteur. */
export const startDemo = createServerFn({ method: "POST" }).handler(async () => {
  if (process.env.DEMO_DISABLED === "true") throw new Error("La démo est momentanément indisponible.")
  const h = getRequestHeaders()
  const ip = (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "local").split(",")[0]!.trim()
  const now = Date.now()
  const recent = (byIp.get(ip) ?? []).filter((t) => now - t < 3600_000)
  if (recent.length >= 3 || (await demoQuotaReached())) throw new Error("Trop de démos créées. Réessayez dans une heure.")
  byIp.set(ip, [...recent, now])

  const id = newId()
  const email = `visiteur-${id.slice(0, 8)}@${DEMO_DOMAIN}`
  const password = `${newId()}${newId()}`.replace(/-/g, "").slice(0, 32)
  const created = await auth.api.signUpEmail({ body: { name: "Visiteur Démo", email, password } })
  const orgId = newId()
  try {
    await db.update(user).set({ dailyDigest: false, emailVerified: true }).where(eq(user.id, created.user.id))
    await db.insert(organization).values({ id: orgId, name: "Atelier Nour (démo)", slug: `demo-${orgId.slice(0, 12)}`, currency: "TND", isDemo: true, plan: "essentiel", agentQuota: 20 })
    await db.insert(member).values({ id: newId(), organizationId: orgId, userId: created.user.id, role: "owner" })
    await seedDemo(orgId, created.user.id)
  } catch (e) {
    // Démo incomplète : on efface tout pour ne pas laisser un espace à moitié rempli.
    await db.delete(organization).where(eq(organization.id, orgId)).catch(() => undefined)
    await db.delete(user).where(eq(user.id, created.user.id)).catch(() => undefined)
    await db.delete(user).where(like(user.email, `%-${orgId.slice(0, 8)}@${DEMO_DOMAIN}`)).catch(() => undefined)
    throw e
  }
  return { ok: true }
})
