import { and, desc, eq, gte, isNotNull, isNull, like, sql } from "drizzle-orm"
import { db } from "@/db"
import { agentAction, agentOwnerQuestion, agentSettings, auditLog, activity, contactNote, conversation, message, organization } from "@/db/schema"
import { todayTunis } from "@/lib/subscription"
import { formatAgentDigest } from "./agent-digest-core"
import type { AgentDigestInput } from "./agent-digest-core"
import { sendWhatsAppText } from "./meta-messaging"
import { questionRef } from "./owner-answer"
import { newId } from "./util"

// Tâche quotidienne : un seul rapport WhatsApp par espace au propriétaire (numéro réglé dans les réglages de l'Agent).
// Lecture seule côté clients : le rapport ne répond à personne, ne modifie aucune fiche, ne change aucune conversation.

const LIST = 5
const DIGEST_ACTION = "agent.digest"
// Jour d'échéance vu de Tunis (les dates sont enregistrées en UTC), comme le résumé par e-mail.
const dueDay = sql`((${activity.dueDate}) AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Tunis')::date`

/** Rassemble ce que le rapport doit dire pour un espace. Lectures seulement, toutes limitées à l'espace. */
export async function collectAgentDigest(orgId: string, today: string, opts: { since?: Date } = {}): Promise<AgentDigestInput> {
  const since = opts.since ?? new Date(Date.now() - 24 * 3_600_000)
  const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [st] = await db.select({ inboxEnabled: agentSettings.inboxEnabled, replyMode: agentSettings.replyMode }).from(agentSettings).where(eq(agentSettings.organizationId, orgId)).limit(1)
  const count = sql<number>`count(*)::int`

  const sentByChannel = await db
    .select({ channel: conversation.channel, n: count })
    .from(message)
    .innerJoin(conversation, eq(conversation.id, message.conversationId))
    .where(and(eq(conversation.organizationId, orgId), eq(message.byAgent, true), isNotNull(message.delivery), gte(message.createdAt, since)))
    .groupBy(conversation.channel)

  const [{ n: notesAdded } = { n: 0 }] = await db
    .select({ n: count })
    .from(contactNote)
    .where(and(eq(contactNote.organizationId, orgId), eq(contactNote.authorName, "Agent"), gte(contactNote.createdAt, since)))

  // Les réponses approuvées sont déjà comptées dans « réponses envoyées » : on ne garde ici que les autres actions.
  const doneWhere = and(eq(agentAction.organizationId, orgId), eq(agentAction.status, "done"), sql`${agentAction.kind} <> 'reply'`, gte(agentAction.decidedAt, since))
  const doneRows = await db.select({ summary: agentAction.summary }).from(agentAction).where(doneWhere).orderBy(desc(agentAction.decidedAt)).limit(LIST)
  const [{ n: doneCount } = { n: 0 }] = await db.select({ n: count }).from(agentAction).where(doneWhere)

  const pendingWhere = and(eq(agentAction.organizationId, orgId), eq(agentAction.status, "pending"), eq(agentAction.kind, "reply"), eq(agentAction.source, "inbox"))
  const pendingRows = await db
    .select({ subject: conversation.subject })
    .from(agentAction)
    .innerJoin(conversation, eq(conversation.id, agentAction.conversationId))
    .where(pendingWhere)
    .orderBy(desc(agentAction.createdAt))
    .limit(LIST)
  const [{ n: pendingCount } = { n: 0 }] = await db.select({ n: count }).from(agentAction).where(pendingWhere)

  const qWhere = and(eq(agentOwnerQuestion.organizationId, orgId), eq(agentOwnerQuestion.status, "pending"))
  const qRows = await db.select({ id: agentOwnerQuestion.id, question: agentOwnerQuestion.question }).from(agentOwnerQuestion).where(qWhere).orderBy(desc(agentOwnerQuestion.createdAt)).limit(LIST)
  const [{ n: qCount } = { n: 0 }] = await db.select({ n: count }).from(agentOwnerQuestion).where(qWhere)

  // Conversations que l'Agent a passées à l'équipe (en pause) et encore ouvertes.
  const handWhere = and(eq(conversation.organizationId, orgId), eq(conversation.agentPaused, true), eq(conversation.status, "open"), isNotNull(conversation.contactId))
  const handRows = await db.select({ subject: conversation.subject }).from(conversation).where(handWhere).orderBy(desc(conversation.updatedAt)).limit(LIST)
  const [{ n: handCount } = { n: 0 }] = await db.select({ n: count }).from(conversation).where(handWhere)

  const [{ n: unmatched } = { n: 0 }] = await db
    .select({ n: count })
    .from(conversation)
    .where(and(eq(conversation.organizationId, orgId), eq(conversation.status, "open"), isNull(conversation.contactId), like(conversation.subject, "À rapprocher%")))

  const open = and(eq(activity.organizationId, orgId), eq(activity.done, false))
  const [{ n: tasksToday } = { n: 0 }] = await db.select({ n: count }).from(activity).where(and(open, sql`${dueDay} = ${today}::date`))
  const [{ n: overdue } = { n: 0 }] = await db.select({ n: count }).from(activity).where(and(open, sql`${dueDay} < ${today}::date`))

  return {
    orgName: org?.name ?? "",
    today,
    inboxEnabled: st?.inboxEnabled ?? false,
    replyMode: st?.replyMode ?? "validation",
    sentByChannel,
    notesAdded,
    actionsDone: { count: doneCount, items: doneRows.map((r) => r.summary) },
    pendingReplies: { count: pendingCount, items: pendingRows.map((r) => r.subject) },
    questions: { count: qCount, items: qRows.map((r) => ({ ref: questionRef(r.id), text: r.question })) },
    handoffs: { count: handCount, items: handRows.map((r) => r.subject) },
    unmatched,
    tasksToday,
    overdue,
  }
}

/** Un seul rapport par espace et par jour : la trace dans le journal sert de repère (rien n'est écrit si l'envoi a échoué, la relance du cron retente). */
const alreadySent = async (orgId: string, today: string) => {
  const [r] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.organizationId, orgId), eq(auditLog.action, DIGEST_ACTION), eq(auditLog.summary, `Rapport du ${today}`)))
    .limit(1)
  return !!r
}

/** Envoie le rapport du matin à chaque propriétaire qui a réglé son numéro WhatsApp. Ne lève jamais d'erreur d'un espace vers les autres. */
export async function runAgentDigest(today = todayTunis(), send: typeof sendWhatsAppText = sendWhatsAppText) {
  const orgs = await db
    .select({ orgId: agentSettings.organizationId, ownerWhatsapp: agentSettings.ownerWhatsapp })
    .from(agentSettings)
    .innerJoin(organization, eq(organization.id, agentSettings.organizationId))
    .where(and(eq(organization.isDemo, false), isNull(organization.suspendedAt), isNotNull(agentSettings.ownerWhatsapp)))

  let sent = 0
  let skipped = 0
  const failed: string[] = []
  for (const o of orgs) {
    if (!o.ownerWhatsapp) continue
    try {
      if (await alreadySent(o.orgId, today)) {
        skipped++
        continue
      }
      const text = formatAgentDigest(await collectAgentDigest(o.orgId, today))
      await send(o.orgId, o.ownerWhatsapp, text)
      await db.insert(auditLog).values({ id: newId(), organizationId: o.orgId, userId: null, userName: "Agent", action: DIGEST_ACTION, summary: `Rapport du ${today}` })
      sent++
    } catch (e) {
      // Cause fréquente : WhatsApp n'autorise un message libre que dans les 24 h après le dernier message du propriétaire.
      console.error("[agent] rapport du matin", e)
      failed.push(o.orgId)
    }
  }
  return { orgs: orgs.length, sent, skipped, failed: failed.length }
}
