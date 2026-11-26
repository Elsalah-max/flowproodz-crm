// Fonctions appelées par la page Agent pour la FAQ qui grandit toute seule (le travail serveur est dans owner-faq.ts).
import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { auditS } from "./audit"
import { addAnswerToFaq, dismissCandidate, ownerQuestionsOf } from "./owner-faq"
import { authed, ownerNotDemo } from "./session"

export const getOwnerQuestions = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => ({ owner: context.session.role === "owner" && !context.session.demo, ...(await ownerQuestionsOf(context.session.organizationId)) }))

/** Ajoute la question et la réponse (relues et éventuellement corrigées par le propriétaire) à la FAQ de l'entreprise. */
export const addOwnerAnswerToFaq = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ id: z.string().min(1).max(64), q: z.string().trim().min(1).max(300), a: z.string().trim().min(1).max(2000) }))
  .handler(async ({ data, context }) => {
    await addAnswerToFaq(context.session.organizationId, data.id, data.q, data.a)
    await auditS(context.session, "agent.faq_grew", `Question ajoutée à la FAQ : ${data.q.slice(0, 80)}`)
    return { ok: true }
  })

/** Ignore une proposition : elle ne sera plus suggérée (mais la question reste visible dans l'historique de la conversation). */
export const dismissFaqCandidate = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .handler(async ({ data, context }) => {
    await dismissCandidate(context.session.organizationId, data.id)
    return { ok: true }
  })
