// Accès base pour la FAQ qui grandit toute seule (aucune fonction appelée par le navigateur ici : voir faq-review.ts).
// Questions posées au propriétaire (ask_owner) : en attente, ou déjà répondues et proposées pour la FAQ.
import { and, desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { agentOwnerQuestion, agentProfile, contact, conversation } from "@/db/schema"

const MAX_ROWS = 60

export type OwnerQuestions = {
  pending: { id: string; question: string; contactName: string | null; createdAt: Date }[]
  candidates: { id: string; question: string; answer: string; contactName: string | null; createdAt: Date }[]
}

/** Questions en attente, et questions répondues pas encore traitées pour la FAQ (ni ajoutées, ni ignorées). */
export async function ownerQuestionsOf(orgId: string): Promise<OwnerQuestions> {
  const rows = await db
    .select({
      id: agentOwnerQuestion.id,
      question: agentOwnerQuestion.question,
      status: agentOwnerQuestion.status,
      answer: agentOwnerQuestion.answer,
      faqStatus: agentOwnerQuestion.faqStatus,
      createdAt: agentOwnerQuestion.createdAt,
      contactFirst: contact.firstName,
      contactLast: contact.lastName,
    })
    .from(agentOwnerQuestion)
    .leftJoin(conversation, eq(conversation.id, agentOwnerQuestion.conversationId))
    .leftJoin(contact, eq(contact.id, conversation.contactId))
    .where(eq(agentOwnerQuestion.organizationId, orgId))
    .orderBy(desc(agentOwnerQuestion.createdAt))
    .limit(MAX_ROWS)
  const name = (r: (typeof rows)[number]) => [r.contactFirst, r.contactLast].filter(Boolean).join(" ").trim() || null
  return {
    pending: rows.filter((r) => r.status === "pending").map((r) => ({ id: r.id, question: r.question, contactName: name(r), createdAt: r.createdAt })),
    candidates: rows
      .filter((r) => r.status === "answered" && r.faqStatus === "none" && r.answer)
      .map((r) => ({ id: r.id, question: r.question, answer: r.answer ?? "", contactName: name(r), createdAt: r.createdAt })),
  }
}

/** Ajoute la question (relue, éventuellement corrigée) à la FAQ de l'entreprise ; marque la question traitée.
 * Refuse si déjà traitée (ajoutée ou ignorée) : jamais deux fois la même entrée dans la FAQ. */
export async function addAnswerToFaq(orgId: string, questionId: string, q: string, a: string) {
  const [row] = await db
    .select({ id: agentOwnerQuestion.id })
    .from(agentOwnerQuestion)
    .where(and(eq(agentOwnerQuestion.id, questionId), eq(agentOwnerQuestion.organizationId, orgId), eq(agentOwnerQuestion.faqStatus, "none")))
    .limit(1)
  if (!row) throw new Error("Cette question a déjà été traitée.")
  const [cur] = await db.select({ faq: agentProfile.faq }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  const faq = [...(cur?.faq ?? []), { q, a }].slice(0, 100)
  await db.insert(agentProfile).values({ organizationId: orgId, faq }).onConflictDoUpdate({ target: agentProfile.organizationId, set: { faq, updatedAt: new Date() } })
  await db.update(agentOwnerQuestion).set({ faqStatus: "added" }).where(eq(agentOwnerQuestion.id, questionId))
}

/** Ignore une proposition : elle ne sera plus jamais suggérée pour la FAQ. */
export async function dismissCandidate(orgId: string, questionId: string) {
  await db.update(agentOwnerQuestion).set({ faqStatus: "dismissed" }).where(and(eq(agentOwnerQuestion.id, questionId), eq(agentOwnerQuestion.organizationId, orgId)))
}
