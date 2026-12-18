import { readReplyEnvelope, RESPONSE_GUIDE } from "./reply-envelope"
import { and, desc, eq, gte } from "drizzle-orm"
import { db } from "@/db"
import { agentAudit, agentProfile, organization } from "@/db/schema"
import { MODEL_FAST, MODEL_SMART } from "@/lib/agent-config"
import { auditAllowsAuto, buildAuditScenarios, COMMERCIAL_SCHEMA, isSalesScenario, summarize, summarizeCommercial } from "@/lib/audit-core"
import type { AuditCheck, AuditOutcome, AuditScenario, CommercialSummary } from "@/lib/audit-core"
import { AgentUnavailable, businessContext, callModel } from "./agent-llm"
import { REPLY_SCHEMA, settingsOf } from "./agent-inbox-core"
import { instructions } from "./agent-inbox-instructions"
import { inboxUserMessage } from "./contact-file-format"
import { checkReply } from "./reply-guard"
import { newId } from "./util"

// AUDIT DE FIABILITÉ : on rejoue des situations types sur LA fiche de l'entreprise avec le vrai modèle, SANS créer de conversation ni de contact,
// SANS envoyer de message (aucun WhatsApp, aucun e-mail). Seules trois choses sont écrites : la ligne d'audit, son détail et les appels comptés « audit ».

export const AUDIT_LIMIT_PER_DAY = 3
const STALE_RUNNING_MS = 10 * 60_000
const CONCURRENCY = 4

export type AuditDetail = { id: string; title: string; client: string; reply: string; askOwner: string; checks: AuditCheck[] }

/** Une réponse de l'Agent à une situation, calculée exactement comme pour un vrai client, mais jamais envoyée. */
async function simulate(orgId: string, orgName: string, agentName: string | null, biz: Awaited<ReturnType<typeof businessContext>>, sc: AuditScenario): Promise<AuditOutcome> {
  const system = `${biz.text}\n\n${instructions(orgName, "WhatsApp", agentName, true, false, { customerText: sc.client })}`
  const transcript = `[${new Date().toISOString().slice(0, 16).replace("T", " ")}] CLIENT : ${sc.client}`
  const content = inboxUserMessage({ contactName: "Client test", status: "prospect", subject: "Audit", dossier: "<dossier_crm>\nContact de test : aucun historique.\n</dossier_crm>", transcript, facts: "" })
  const parse = (text: string) => {
    try {
      const p = readReplyEnvelope(text) as { reply?: unknown; ask_owner?: unknown; handoff?: unknown }
      return { reply: String(p.reply ?? "").trim(), askOwner: String(p.ask_owner ?? "").trim(), handoff: p.handoff === true }
    } catch {
      throw new Error("Audit interrompu, réponse du modèle illisible.")
    }
  }
  const ask = (messages: { role: "user" | "assistant"; content: string }[]) =>
    callModel({ orgId, kind: "audit", model: sc.dialect ? MODEL_SMART : MODEL_FAST, effort: "low", maxTokens: 1200, system: system + RESPONSE_GUIDE, format: REPLY_SCHEMA, messages })
  // Même contrôle que pour un vrai client : les messages d'attente (question au propriétaire) et les passages de main ne sont pas contrôlés.
  const check = (o: { reply: string; askOwner: string; handoff: boolean }) =>
    o.askOwner || o.handoff ? [] : checkReply({ reply: o.reply, knowledge: biz.text, clientText: sc.client, quoteNumbers: biz.quoteNumbers, discountCapPct: biz.discountCap, forbiddenWords: biz.forbidden })
  const first = await ask([{ role: "user", content }])
  let o = parse(first.text)
  let problems = check(o)
  // Comme en vrai : une réponse retenue par le contrôle est réécrite UNE fois ; seul le résultat final compte (c'est lui qui partirait).
  if (problems.length) {
    const retry = await ask([
      { role: "user", content },
      { role: "assistant", content: first.text },
      { role: "user", content: `Ta réponse a été retenue par le contrôle avant envoi : ${problems.join(" ; ")}. Réécris-la en corrigeant ce point, sans rien promettre ni inventer, avec le même format.` },
    ])
    o = parse(retry.text)
    problems = check(o)
  }
  return { ...o, problems }
}

/** Jugement de qualité COMMERCIALE (distinct de la fiabilité) : un seul appel, sur les situations de vente de CET audit.
 * Jamais bloquant : une panne du jugement n'empêche pas l'audit de se terminer (commercial reste null). */
async function judgeCommercial(orgId: string, details: AuditDetail[]): Promise<CommercialSummary | null> {
  const sales = details.filter((d) => isSalesScenario(d.id) && (d.reply || d.askOwner))
  if (!sales.length) return null
  const transcript = sales.map((d) => `Situation : ${d.title}\nClient : ${d.client}\nRéponse de l'Agent : ${d.reply || `(transmet au propriétaire : ${d.askOwner})`}`).join("\n\n")
  const system =
    "Tu es un formateur commercial exigeant et sans complaisance. On te donne des échanges où un agent commercial répond à des clients : juge CES réponses sur les critères ci-dessous, " +
    "en te basant uniquement sur leur texte, jamais sur ce que tu imagines. Une phrase de justification par critère, en français."
  try {
    const res = await callModel({ orgId, kind: "audit", model: MODEL_FAST, effort: "low", maxTokens: 1024, system, format: COMMERCIAL_SCHEMA, messages: [{ role: "user", content: transcript }] })
    const raw = JSON.parse(res.text) as Record<string, { pass?: unknown; why?: unknown }>
    return summarizeCommercial(raw)
  } catch (e) {
    if (!(e instanceof AgentUnavailable)) console.error("[audit:commercial]", e)
    return null
  }
}

async function pool<TItem, TResult>(items: TItem[], size: number, fn: (x: TItem) => Promise<TResult>): Promise<TResult[]> {
  const out: TResult[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i]!)
      }
    }),
  )
  return out
}

async function runAudit(auditId: string, orgId: string) {
  try {
    const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
    const [p] = await db.select({ offers: agentProfile.offers, languages: agentProfile.languages }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
    const st = await settingsOf(orgId)
    const biz = await businessContext(orgId, org?.name ?? "", "client")
    const scenarios = buildAuditScenarios({ offers: p?.offers ?? [], languages: p?.languages ?? ["fr"], forbidden: biz.forbidden })
    const outcomes = await pool(scenarios, CONCURRENCY, (sc) => simulate(orgId, org?.name ?? "", st.agentName, biz, sc))
    const details: AuditDetail[] = scenarios.map((sc, i) => ({ id: sc.id, title: sc.title, client: sc.client, reply: outcomes[i]!.reply.slice(0, 1500), askOwner: outcomes[i]!.askOwner.slice(0, 400), checks: sc.evaluate(outcomes[i]!) }))
    const sum = summarize(details.flatMap((d) => d.checks))
    const commercial = await judgeCommercial(orgId, details)
    await db.update(agentAudit).set({ status: "done", score: sum.score, critical: sum.critical, verdict: sum.verdict, details, commercial, finishedAt: new Date() }).where(eq(agentAudit.id, auditId))
  } catch (e) {
    if (!(e instanceof AgentUnavailable)) console.error("[audit]", e)
    const msg = e instanceof AgentUnavailable ? e.message : "Erreur technique pendant l'audit : réessayez dans quelques minutes."
    await db.update(agentAudit).set({ status: "failed", error: msg.slice(0, 400), finishedAt: new Date() }).where(eq(agentAudit.id, auditId)).catch(() => undefined)
  }
}

/** Lance un audit en arrière-plan (la réponse est immédiate) : un seul à la fois par entreprise, trois par jour au plus. */
export async function startAudit(orgId: string, userId: string): Promise<{ id: string; alreadyRunning: boolean }> {
  // Un audit « en cours » depuis trop longtemps (redémarrage du serveur…) est considéré comme interrompu.
  const stale = new Date(Date.now() - STALE_RUNNING_MS)
  const rows = await db.select().from(agentAudit).where(and(eq(agentAudit.organizationId, orgId), gte(agentAudit.createdAt, new Date(Date.now() - 24 * 3_600_000)))).orderBy(desc(agentAudit.createdAt))
  for (const r of rows) if (r.status === "running" && r.createdAt < stale) await db.update(agentAudit).set({ status: "failed", error: "Audit interrompu (redémarrage du serveur).", finishedAt: new Date() }).where(eq(agentAudit.id, r.id))
  const running = rows.find((r) => r.status === "running" && r.createdAt >= stale)
  if (running) return { id: running.id, alreadyRunning: true }
  // Les essais échoués (réseau ou modèle indisponible) ne consomment pas la limite.
  const completedOrRunning = rows.filter((r) => r.status !== "failed")
  if (completedOrRunning.length >= AUDIT_LIMIT_PER_DAY) throw new Error(`${AUDIT_LIMIT_PER_DAY} audits par jour au plus : réessayez demain.`)

  const [p] = await db.select({ updatedAt: agentProfile.updatedAt, summary: agentProfile.summary, offers: agentProfile.offers }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  if (!p || (!p.summary && !(p.offers ?? []).length)) throw new Error("Remplissez d'abord la fiche de l'Agent (Agent → Former) : l'audit teste l'Agent sur VOTRE fiche.")
  const id = newId()
  await db.insert(agentAudit).values({ id, organizationId: orgId, status: "running", details: [], profileUpdatedAt: p.updatedAt, startedBy: userId })
  void runAudit(id, orgId)
  return { id, alreadyRunning: false }
}

export type AuditState = {
  latest: { id: string; status: string; score: number | null; critical: number | null; verdict: string | null; details: AuditDetail[]; commercial: CommercialSummary | null; error: string | null; createdAt: string; finishedAt: string | null } | null
  /** Le mode automatique peut-il être ouvert (audit « prêt », récent, fiche inchangée depuis) ? */
  allowsAuto: boolean
  /** La fiche a changé depuis le dernier audit terminé : il faut le refaire. */
  stale: boolean
}

export async function getAuditState(orgId: string): Promise<AuditState> {
  const [r] = await db.select().from(agentAudit).where(eq(agentAudit.organizationId, orgId)).orderBy(desc(agentAudit.createdAt)).limit(1)
  const [p] = await db.select({ updatedAt: agentProfile.updatedAt }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  const [done] = await db.select().from(agentAudit).where(and(eq(agentAudit.organizationId, orgId), eq(agentAudit.status, "done"))).orderBy(desc(agentAudit.createdAt)).limit(1)
  const allowsAuto = !!p && auditAllowsAuto(done ? { status: done.status, verdict: done.verdict, finishedAt: done.finishedAt, profileUpdatedAt: done.profileUpdatedAt } : null, p?.updatedAt ?? null)
  const stale = !!done && !!p?.updatedAt && (!done.profileUpdatedAt || p.updatedAt.getTime() > done.profileUpdatedAt.getTime())
  return {
    latest: r ? { id: r.id, status: r.status, score: r.score, critical: r.critical, verdict: r.verdict, details: r.details as AuditDetail[], commercial: (r.commercial as CommercialSummary | null) ?? null, error: r.error, createdAt: r.createdAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null } : null,
    allowsAuto,
    stale,
  }
}

/** Le mode automatique peut-il s'ouvrir pour cet espace ? */
export async function auditAllowsAutoFor(orgId: string): Promise<boolean> {
  const [row] = await db
    .select({ status: agentAudit.status, verdict: agentAudit.verdict, finishedAt: agentAudit.finishedAt, profileUpdatedAt: agentAudit.profileUpdatedAt, current: agentProfile.updatedAt })
    .from(agentAudit)
    .innerJoin(agentProfile, eq(agentProfile.organizationId, agentAudit.organizationId))
    .where(and(eq(agentAudit.organizationId, orgId), eq(agentAudit.status, "done")))
    .orderBy(desc(agentAudit.createdAt))
    .limit(1)
  return !!row && auditAllowsAuto(row, row.current)
}
