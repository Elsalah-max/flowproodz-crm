// Google Analytics (GA4) par client : travail serveur (base, API Google). Fichier SERVEUR uniquement (jamais importé
// par un écran : voir ganalytics-fns.ts pour les fonctions appelées par les écrans).
import { auditS } from "./audit"
import { freshAccessToken, gaConnection, gaReport, listGaProperties, revokeGa, saveGaConnection, signGaState, verifyGaChoice } from "./ganalytics"
import type { GaReport } from "./ganalytics"

type AuditSession = { session: { organizationId: string; userId: string; name: string } }

export async function gaStatusOf(orgId: string, owner: boolean) {
  const c = await gaConnection(orgId)
  return { owner, connected: !!c, email: c?.email ?? "", propertyName: c?.propertyName ?? "" }
}

/** Démarre la connexion : état signé propre à Analytics, consommé par le retour Gmail (/api/integrations/gmail/callback). */
export const gaStartState = (orgId: string, userId: string) => signGaState(orgId, userId)

async function checkChoice(choice: string, orgId: string, userId: string) {
  const state = verifyGaChoice(choice)
  if (!state || state.orgId !== orgId || state.userId !== userId) throw new Error("Ce lien a expiré. Recommencez la connexion.")
  return state
}

export async function getGaChoicesOf(choice: string, orgId: string, userId: string) {
  const state = await checkChoice(choice, orgId, userId)
  const accessToken = await freshAccessToken(state.userToken)
  return { options: await listGaProperties(accessToken) }
}

export async function confirmGaChoiceCore(choice: string, propertyId: string, session: AuditSession["session"]) {
  const state = await checkChoice(choice, session.organizationId, session.userId)
  const accessToken = await freshAccessToken(state.userToken)
  const found = (await listGaProperties(accessToken)).find((p) => p.id === propertyId)
  if (!found) throw new Error("Introuvable. Recommencez la connexion.")
  await saveGaConnection(session.organizationId, state.email, state.userToken, found.id, found.label)
  await auditS(session, "integrations.ga_connected", `Google Analytics connecté (${found.label})`)
  return { ok: true, propertyName: found.label }
}

export async function disconnectGaCore(orgId: string) {
  await revokeGa(orgId)
  return { ok: true }
}

export async function gaReportOf(orgId: string, since: string, until: string): Promise<{ connected: boolean; since: string; until: string; report: GaReport | null }> {
  const c = await gaConnection(orgId)
  if (!c) return { connected: false, since, until, report: null }
  return { connected: true, since, until, report: await gaReport(orgId, since, until) }
}
