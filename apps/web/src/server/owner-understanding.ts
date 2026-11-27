import { MODEL_FAST } from "@/lib/agent-config"
import { CLEAR, UNDERSTANDING_SCHEMA, parseUnderstanding } from "@/lib/understanding"
import type { Understanding } from "@/lib/understanding"
import { callModel } from "./agent-llm"

// Protocole de compréhension sur le WhatsApp du PROPRIÉTAIRE : avant de répondre, un appel court au modèle rapide vérifie que
// le message a un sens pour son travail (CRM, clients, devis, factures, rendez-vous…). La décision est ensuite prise par le
// logiciel (lib/understanding.ts) : jamais de réponse construite sur un mot mal transcrit (« devis » entendu « 2V »).

const SCHEMA = { type: "object", properties: { understanding: UNDERSTANDING_SCHEMA }, required: ["understanding"], additionalProperties: false }

/** Ne lève jamais d'erreur : en cas de panne, le message est traité comme avant (« clair »). */
export async function checkOwnerUnderstanding(
  orgId: string,
  i: { orgName: string; company: string; recent: { role: "user" | "assistant"; content: string }[]; text: string; voice: boolean; pendingClientQuestions: string[] },
): Promise<Understanding> {
  try {
    const system = [
      `Tu vérifies si l'assistant commercial de ${i.orgName} a bien compris le dernier message de son PROPRIÉTAIRE (son patron), reçu sur WhatsApp.`,
      "Cet assistant gère le CRM de l'entreprise : prospects, clients, opportunités, devis, factures, paiements, rendez-vous, relances, questions des clients en attente. Le patron lui parle de son travail, en français, en tunisien ou en arabe, souvent par messages vocaux transcrits automatiquement.",
      `Ce que fait l'entreprise : ${i.company.slice(0, 1200) || "(non renseigné)"}`,
      i.pendingClientQuestions.length ? `Questions de clients qui attendent sa réponse : ${i.pendingClientQuestions.map((q) => `« ${q.slice(0, 200)} »`).join(" ; ")}` : "Aucune question de client en attente.",
      "",
      "Règles :",
      "- « clair » si le sens général est clair et concerne son travail ou la conversation en cours, même avec des fautes ou du dialecte. Une demande courte mais compréhensible (« relance Sonia », « chnoua jdid ») est claire.",
      "- « mot_douteux » si un mot ou un passage n'a pas de sens pour cette entreprise (une voiture, une batterie, « 2V »…) : c'est probablement un mot mal transcrit. doubt = ce mot ; question = UNE question courte, en tutoyant, dans la langue et l'alphabet du message, qui propose la piste la plus probable tirée du contexte (ex. un devis en attente : « Quand tu dis 2V, tu parles du devis de [client] ? »).",
      "- « incomprehensible » si tu ne comprends pas du tout ce qu'il demande.",
      "- Ne devine jamais : dans le doute, ce n'est pas « clair ».",
    ].join("\n")
    const history = i.recent
      .slice(-6)
      .map((m) => `${m.role === "user" ? "PATRON" : "ASSISTANT"} : ${m.content.slice(0, 400)}`)
      .join("\n")
    const res = await callModel({
      orgId,
      kind: "chat",
      model: MODEL_FAST,
      effort: "low",
      maxTokens: 700,
      system,
      format: SCHEMA,
      messages: [{ role: "user", content: `${history ? `Échanges récents :\n${history}\n\n` : ""}Dernier message du patron${i.voice ? " (VOCAL transcrit automatiquement, des mots peuvent être faux)" : ""} : « ${i.text.slice(0, 1500)} »` }],
    })
    return parseUnderstanding((JSON.parse(res.text) as { understanding?: unknown }).understanding)
  } catch (e) {
    console.error("[agent] vérification de compréhension (propriétaire)", e instanceof Error ? e.message : e)
    return CLEAR
  }
}
