// MÉTIER de la configuration conversationnelle : lecture/écriture de la configuration structurée, entretien,
// récapitulatif, validation, vérification périodique, scénarios. Aucune fonction serveur (createServerFn) ici :
// elles vivent dans agent-config.ts, qui appelle ce module (le navigateur ne doit jamais voir ce fichier).

import { and, asc, desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { agentConfigChange, agentConfigField, agentConfigMessage, agentConfigReview, agentProfile, agentQaScenario } from "@/db/schema"
import { MODEL_FAST } from "@/lib/agent-config"
import { GENERAL_QUESTIONS } from "@/lib/agent-profile"
import type { Sector } from "@/lib/agent-profile"
import { configFields, isCommercialKey, isPrivateKey } from "@/lib/agent-config-fields"
import {
  applyConfigUpdates,
  alreadyGreeted,
  buildRecap,
  canActivate,
  canTransition,
  configHealth,
  configProgress,
  deriveStatuses,
  enforceReplyQuality,
  nextQuestions,
  normalizeText,
  readFieldValue,
  stateAfterChange,
} from "@/lib/agent-config-core"
import type { ConfigChange, ConfigSnapshot, ConfigSource, ConfigState, FieldStatus, RecapSection, StatusMap } from "@/lib/agent-config-core"
import { AgentUnavailable, callModel, isAgentConfigured } from "./agent-llm"
import { newId } from "./util"

// ASSISTANT DE CONFIGURATION CONVERSATIONNELLE : le client parle, l'Agent remplit la fiche.
//
// Le formulaire et la conversation écrivent dans la MÊME configuration structurée (agent_profile) : aucune duplication,
// aucun champ supprimé, et rien n'est activé sans une validation explicite du client.
//
// Le métier est écrit ici en fonctions simples et testables (comme inbound.ts) ; les `createServerFn` en fin de fichier
// ne font que vérifier l'accès puis appeler ces fonctions.

/** Entreprise et personne qui agissent. */
export type Actor = { organizationId: string; organizationName: string; userId: string; name: string; mailLang: "fr" | "en"; demo: boolean }

const REVIEW_DAYS = 7
// 30 messages is an explicit product requirement. Keep headroom so the first
// answers and greeting remain available; the structured configuration remains
// the source of truth as the conversation grows further.
const HISTORY_WINDOW = 40
const MAX_QUESTIONS_PER_TURN = 2

const reviewDue = (row: { nextDueAt?: Date | null; snoozedUntil?: Date | null } | undefined, now: Date) => {
  if (!row) return true
  if (row.snoozedUntil && row.snoozedUntil.getTime() > now.getTime()) return false
  return !row.nextDueAt || row.nextDueAt.getTime() <= now.getTime()
}

// ---------------------------------------------------------------------------
// Lecture de la configuration (une seule source : agent_profile + statuts)
// ---------------------------------------------------------------------------

export type LoadedConfig = {
  config: ConfigSnapshot
  statuses: StatusMap
  progress: { asked: Record<string, string>; skipped: Record<string, string> }
  state: ConfigState
  stateChangedAt: Date | null
  validatedAt: Date | null
  updatedAt: Date | null
}

export async function loadConfig(orgId: string): Promise<LoadedConfig> {
  const [p] = await db.select().from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  const rows = await db.select().from(agentConfigField).where(eq(agentConfigField.organizationId, orgId))
  const statuses: StatusMap = {}
  for (const r of rows)
    statuses[r.fieldKey] = {
      status: r.status as FieldStatus,
      source: r.source as ConfigSource,
      updatedAt: r.updatedAt?.toISOString() ?? "",
      confirmedAt: r.confirmedAt?.toISOString() ?? null,
    }
  const config: ConfigSnapshot = {
    sector: (p?.sector as Sector | null) ?? null,
    answers: p?.answers ?? {},
    tone: p?.tone ?? "vous_chaleureux",
    languages: p?.languages ?? ["fr"],
    offers: p?.offers ?? [],
    faq: p?.faq ?? [],
    summary: p?.summary ?? null,
    summaryValidated: !!p?.summaryValidatedAt,
  }
  return {
    config,
    statuses: deriveStatuses(config, statuses),
    progress: { asked: p?.configProgress?.asked ?? {}, skipped: p?.configProgress?.skipped ?? {} },
    state: (p?.configState as ConfigState) ?? "brouillon",
    stateChangedAt: p?.configStateChangedAt ?? null,
    validatedAt: p?.summaryValidatedAt ?? null,
    updatedAt: p?.updatedAt ?? null,
  }
}

/** Écrit la configuration structurée : c'est le même enregistrement que celui du formulaire. */
async function writeConfig(orgId: string, config: ConfigSnapshot, patch: { state?: ConfigState; progress?: LoadedConfig["progress"] }, userId: string) {
  const set = {
    sector: config.sector,
    answers: config.answers,
    tone: config.tone,
    languages: config.languages,
    ...(patch.state ? { configState: patch.state, configStateChangedAt: new Date() } : {}),
    ...(patch.progress ? { configProgress: patch.progress } : {}),
    updatedBy: userId,
    updatedAt: new Date(),
  }
  await db.insert(agentProfile).values({ organizationId: orgId, ...set }).onConflictDoUpdate({ target: agentProfile.organizationId, set })
}

/** Enregistre le statut et la provenance des champs modifiés. */
async function writeStatuses(orgId: string, statuses: StatusMap, keys: string[], userId: string) {
  for (const key of keys) {
    const meta = statuses[key]
    if (!meta) continue
    const set = { status: meta.status, source: meta.source, confirmedAt: meta.confirmedAt ? new Date(meta.confirmedAt) : null, updatedBy: userId, updatedAt: new Date() }
    await db
      .insert(agentConfigField)
      .values({ organizationId: orgId, fieldKey: key, ...set })
      .onConflictDoUpdate({ target: [agentConfigField.organizationId, agentConfigField.fieldKey], set })
  }
}

/** Historique : ancienne valeur, nouvelle valeur, date (posée par la base), auteur, confirmation du client. */
async function writeChanges(orgId: string, changes: { fieldKey: string; oldValue: string; newValue: string; source: ConfigSource; confirmed: boolean }[], author: { id: string; name: string }) {
  if (!changes.length) return
  await db.insert(agentConfigChange).values(
    changes.map((c) => ({
      id: newId(),
      organizationId: orgId,
      fieldKey: c.fieldKey,
      oldValue: normalizeText(c.oldValue, 3000),
      newValue: normalizeText(c.newValue, 3000),
      source: c.source,
      authorId: author.id,
      authorName: (author.name || "").slice(0, 120),
      confirmed: c.confirmed,
    })),
  )
}

export async function loadChanges(orgId: string, limit = 200): Promise<ConfigChange[]> {
  const rows = await db.select().from(agentConfigChange).where(eq(agentConfigChange.organizationId, orgId)).orderBy(desc(agentConfigChange.createdAt)).limit(limit)
  return rows.map((r) => ({
    fieldKey: r.fieldKey,
    oldValue: r.oldValue,
    newValue: r.newValue,
    source: r.source as ConfigSource,
    authorName: r.authorName || null,
    confirmed: r.confirmed,
    createdAt: r.createdAt.toISOString(),
  }))
}

// ---------------------------------------------------------------------------
// Espace de travail : tout ce que l'écran « Configurer » affiche
// ---------------------------------------------------------------------------

export async function configWorkspace(actor: Actor) {
  const lang = actor.mailLang
  const loaded = await loadConfig(actor.organizationId)
  const [changes, messages, review, scenarios] = await Promise.all([
    loadChanges(actor.organizationId),
    db.select().from(agentConfigMessage).where(eq(agentConfigMessage.organizationId, actor.organizationId)).orderBy(asc(agentConfigMessage.createdAt)).limit(200),
    db.select().from(agentConfigReview).where(eq(agentConfigReview.organizationId, actor.organizationId)).limit(1),
    db.select().from(agentQaScenario).where(eq(agentQaScenario.organizationId, actor.organizationId)).orderBy(asc(agentQaScenario.createdAt)),
  ])
  const snoozed = review[0]?.snoozedUntil ?? null
  const now = Date.now()
  const progress = configProgress(loaded.config, loaded.statuses)
  return {
    lang,
    orgName: actor.organizationName,
    keyReady: isAgentConfigured(),
    config: loaded.config,
    statuses: loaded.statuses,
    progress: { ...progress, asked: Object.keys(loaded.progress.asked).length, skipped: Object.keys(loaded.progress.skipped) },
    state: loaded.state,
    stateChangedAt: loaded.stateChangedAt?.toISOString() ?? null,
    validatedAt: loaded.validatedAt?.toISOString() ?? null,
    updatedAt: loaded.updatedAt?.toISOString() ?? null,
    recap: buildRecap(loaded.config, lang, loaded.statuses),
    health: configHealth(loaded.config, loaded.statuses, changes),
    changes: changes.slice(0, 50),
    messages: messages.map((m) => ({ id: m.id, role: m.role, content: m.content, updates: m.updates, createdAt: m.createdAt.toISOString() })),
    review: {
      lastDoneAt: review[0]?.lastDoneAt?.toISOString() ?? null,
      nextDueAt: review[0]?.nextDueAt?.toISOString() ?? null,
      snoozedUntil: snoozed?.toISOString() ?? null,
      doneCount: review[0]?.doneCount ?? 0,
      due: reviewDue(review[0], new Date(now)),
      questions: reviewQuestions(lang),
    },
    scenarios: scenarios.map((x) => ({ id: x.id, intent: x.intent, question: x.question, expected: x.expected, status: x.status })),
    activation: canActivate(loaded.config, loaded.statuses),
    fields: configFields(loaded.config.sector).map((f) => ({
      key: f.key,
      group: f.group,
      label: f.label,
      hint: f.hint ?? null,
      kind: f.kind,
      store: f.store,
      question: f.question,
      required: !!f.required,
      commercial: isCommercialKey(f.key),
      private: isPrivateKey(f.key),
      choices: f.choices ?? null,
      value: readFieldValue(loaded.config, f),
      status: loaded.statuses[f.key]?.status ?? "incomplet",
    })),
  }
}

// ---------------------------------------------------------------------------
// Le tour de conversation
// ---------------------------------------------------------------------------

export type Turn = { reply: string; updates: { key: string; value: string; explicit: boolean }[]; ask: string[]; finish: boolean }

const askedKeys = (loaded: LoadedConfig) => [...Object.keys(loaded.progress.asked), ...Object.keys(loaded.progress.skipped)]

/** Réponse hors ligne (aucun modèle disponible) : le parcours continue quand même, avec les questions du catalogue. */
export function offlineTurn(loaded: LoadedConfig, lang: "fr" | "en", greeted: boolean): Turn {
  const ask = nextQuestions(loaded.config, { asked: askedKeys(loaded), max: MAX_QUESTIONS_PER_TURN })
  if (!ask.length)
    return {
      reply: lang === "fr" ? "J'ai tout ce qu'il me faut. Voulez-vous voir le récapitulatif pour le valider ?" : "I have everything I need. Would you like to see the summary and approve it?",
      updates: [],
      ask: [],
      finish: true,
    }
  const intro = greeted ? "" : lang === "fr" ? "Bonjour ! Je vais remplir votre fiche avec vous. " : "Hello! Let's fill in your profile together. "
  const questions = ask.map((f) => f.question[lang]).join(" ")
  return { reply: enforceReplyQuality(`${intro}${questions}`, { maxSentences: 3, alreadyIntroduced: greeted }), updates: [], ask: ask.map((f) => f.key), finish: false }
}

const TURN_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string", description: "Ta réponse au client : 1 à 3 phrases, chaleureuse, sans longue introduction, avec au plus 2 questions." },
    updates: {
      type: "array",
      description: "Champs de la fiche à écrire, UNIQUEMENT à partir de ce que le client vient de dire. Vide si le client n'apporte rien de nouveau.",
      items: {
        type: "object",
        properties: {
          key: { type: "string" },
          value: { type: "string", description: "La valeur, telle que le client l'a dite (sans rien ajouter)." },
          explicit: { type: "boolean", description: "true si le client a énoncé lui-même cette information ; false si tu la déduis." },
        },
        required: ["key", "value", "explicit"],
        additionalProperties: false,
      },
    },
    ask: { type: "array", description: "Clés des champs que tu poses comme question dans reply (0 à 2).", items: { type: "string" } },
    finish: { type: "boolean", description: "true quand tu estimes l'entretien assez complet pour passer au récapitulatif." },
  },
  required: ["reply", "updates", "ask", "finish"],
  additionalProperties: false,
}

/** Bloc « configuration actuelle » : la vérité structurée, plus fiable qu'un historique de conversation très long. */
export function configBlock(loaded: LoadedConfig, lang: "fr" | "en") {
  const lines: string[] = ["<configuration_actuelle>"]
  for (const f of configFields(loaded.config.sector)) {
    const value = readFieldValue(loaded.config, f)
    const status = loaded.statuses[f.key]?.status ?? "incomplet"
    lines.push(`${f.key} [${status}] (${f.label[lang]}) : ${value || "—"}`)
  }
  lines.push("</configuration_actuelle>")
  const missing = nextQuestions(loaded.config, { asked: askedKeys(loaded), max: 6 })
  if (missing.length) lines.push("", "<questions_a_poser>", ...missing.map((f) => `${f.key} : ${f.question[lang]}`), "</questions_a_poser>")
  return lines.join("\n")
}

export const CONFIG_SYSTEM = (lang: "fr" | "en") => `Tu es l'assistant qui configure l'Agent IA d'une entreprise dans le CRM Flowproodz. Tu discutes avec le dirigeant pour remplir sa fiche.

RÈGLES ABSOLUES
- N'invente JAMAIS. Tu n'écris un champ que si le client vient de le dire. Information absente : tu poses la question.
- Une information commerciale (prix, devis, remise, délais, conditions, autonomie, actions autorisées) n'est écrite que si le client l'a dite EXPLICITEMENT (explicit = true). Sinon tu la demandes.
- Tu ne poses JAMAIS toutes les questions d'un coup : au plus DEUX questions par message, une seule si possible.
- Une réponse simple = 1 à 3 phrases. Pas de longs paragraphes, pas de listes interminables.
- Tu ne te présentes pas à nouveau si tu l'as déjà fait. Tu ne répètes pas une question déjà répondue.
- Tu suis l'ordre de progression : identité, puis services du secteur, puis horaires, puis prix et règles, puis ton, puis règles et transfert humain.
- Tu utilises les valeurs déjà confirmées telles quelles ; si le client corrige, tu écris la nouvelle valeur dans le champ correspondant.
- Tu réponds dans la langue du client (${lang === "fr" ? "français par défaut" : "anglais par défaut"}).

RÉPONSE ATTENDUE
Un JSON : reply (ta réponse au client, qui contient les questions), updates (les champs à écrire d'après ce que le client vient de dire), ask (les clés que tu viens de demander), finish (true si la fiche est assez complète pour un récapitulatif).`

/**
 * Un tour de conversation : enregistre le message, demande au modèle les champs à écrire, puis les écrit dans la MÊME
 * configuration que le formulaire, avec statut et historique. Si le modèle n'est pas disponible, le parcours continue
 * avec les questions du catalogue : aucune invention, aucune perte.
 */
export async function runConfigTurn(actor: Actor, rawText: string) {
  const lang = actor.mailLang
  const text = normalizeText(rawText, 4000)
  if (!text) throw new Error("Écrivez votre réponse")
  const loaded = await loadConfig(actor.organizationId)

  await db.insert(agentConfigMessage).values({ id: newId(), organizationId: actor.organizationId, role: "user", content: text })

  const history = await db.select({ role: agentConfigMessage.role, content: agentConfigMessage.content }).from(agentConfigMessage).where(eq(agentConfigMessage.organizationId, actor.organizationId)).orderBy(desc(agentConfigMessage.createdAt)).limit(HISTORY_WINDOW)
  const chrono = [...history].reverse()
  const greeted = alreadyGreeted(chrono)

  let turn: Turn
  if (!isAgentConfigured()) {
    turn = offlineTurn(loaded, lang, greeted)
  } else {
    try {
      const res = await callModel({
        orgId: actor.organizationId,
        kind: "config",
        model: MODEL_FAST,
        maxTokens: 1200,
        effort: "low",
        system: `${CONFIG_SYSTEM(lang)}\n\n${configBlock(loaded, lang)}\n\nSecteur de l'entreprise : ${loaded.config.sector ?? "inconnu"}.`,
        format: TURN_SCHEMA,
        messages: chrono.map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content })),
      })
      const parsed = JSON.parse(res.text) as Partial<Turn>
      turn = {
        reply: typeof parsed.reply === "string" ? parsed.reply : "",
        updates: Array.isArray(parsed.updates) ? parsed.updates.filter((u) => u && typeof u.key === "string" && typeof u.value === "string").slice(0, 12) : [],
        ask: Array.isArray(parsed.ask) ? parsed.ask.filter((k) => typeof k === "string").slice(0, MAX_QUESTIONS_PER_TURN) : [],
        finish: parsed.finish === true,
      }
      if (!turn.reply.trim()) turn = offlineTurn(loaded, lang, greeted)
    } catch (e) {
      if (e instanceof AgentUnavailable) console.warn("[agent-config] repli hors ligne :", e.message)
      else console.warn("[agent-config] réponse inexploitable, repli hors ligne :", e instanceof Error ? e.message : e)
      turn = offlineTurn(loaded, lang, greeted)
    }
  }

  // Écriture dans la MÊME configuration que le formulaire, avec les garde-fous commerciaux.
  const result = applyConfigUpdates({ config: loaded.config, statuses: loaded.statuses, updates: turn.updates, source: "conversation" })
  const appliedKeys = result.applied.map((a) => a.key)
  const now = new Date()
  const nextState = result.applied.length ? stateAfterChange(loaded.state) : loaded.state
  const progress = { asked: { ...loaded.progress.asked }, skipped: loaded.progress.skipped }
  for (const key of [...turn.ask, ...appliedKeys]) progress.asked[key] = now.toISOString()

  if (result.applied.length) {
    await writeConfig(actor.organizationId, result.config, { state: nextState, progress }, actor.userId)
    await writeStatuses(actor.organizationId, result.statuses, appliedKeys, actor.userId)
    await writeChanges(
      actor.organizationId,
      result.applied.map((a) => ({ fieldKey: a.key, oldValue: a.oldValue, newValue: a.newValue, source: "conversation" as ConfigSource, confirmed: a.status === "confirme" })),
      { id: actor.userId, name: actor.name || actor.organizationName },
    )
  } else {
    await db
      .insert(agentProfile)
      .values({ organizationId: actor.organizationId, configProgress: progress, updatedBy: actor.userId })
      .onConflictDoUpdate({ target: agentProfile.organizationId, set: { configProgress: progress, updatedAt: now } })
  }

  const reply = enforceReplyQuality(turn.reply, { maxSentences: 3, alreadyIntroduced: greeted }) || (lang === "fr" ? "D'accord, je note." : "Noted.")
  await db.insert(agentConfigMessage).values({
    id: newId(),
    organizationId: actor.organizationId,
    role: "assistant",
    content: reply,
    updates: result.applied.map((a) => ({ key: a.key, status: a.status as string })),
  })

  return {
    reply,
    applied: result.applied.map((a) => ({ key: a.key, label: a.field.label[lang], oldValue: a.oldValue, newValue: a.newValue, status: a.status, contradiction: a.contradiction })),
    rejected: result.rejected,
    asked: turn.ask,
    finish: turn.finish,
    state: nextState,
  }
}

/** Le client répond « plus tard » : la question ne sera plus reposée d'elle-même. */
export async function skipConfigQuestion(actor: Actor, key: string) {
  const loaded = await loadConfig(actor.organizationId)
  const progress = { asked: { ...loaded.progress.asked }, skipped: { ...loaded.progress.skipped, [key]: new Date().toISOString() } }
  await db
    .insert(agentProfile)
    .values({ organizationId: actor.organizationId, configProgress: progress, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: agentProfile.organizationId, set: { configProgress: progress, updatedAt: new Date() } })
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Modification depuis le formulaire : MÊME configuration, MÊME historique
// ---------------------------------------------------------------------------

/**
 * Enregistre UN champ, comme le fait le formulaire. La conversation l'utilisera immédiatement : à chaque tour, elle relit
 * la configuration enregistrée (aucun cache, aucune copie).
 */
export async function saveConfigField(actor: Actor, key: string, value: string) {
  const loaded = await loadConfig(actor.organizationId)
  const result = applyConfigUpdates({ config: loaded.config, statuses: loaded.statuses, updates: [{ key, value, explicit: true }], source: "formulaire" })
  if (result.rejected.length) {
    const reason = result.rejected[0]!.reason
    throw new Error(reason === "inconnu" ? "Champ inconnu" : reason === "invalide" ? "Valeur invalide pour ce champ" : "Ce champ n'accepte pas cette valeur")
  }
  const nextState = stateAfterChange(loaded.state)
  await writeConfig(actor.organizationId, result.config, { state: nextState }, actor.userId)
  await writeStatuses(actor.organizationId, result.statuses, [key], actor.userId)
  await writeChanges(
    actor.organizationId,
    result.applied.map((a) => ({ fieldKey: a.key, oldValue: a.oldValue, newValue: a.newValue, source: "formulaire" as ConfigSource, confirmed: true })),
    { id: actor.userId, name: actor.name || actor.organizationName },
  )
  return { ok: true, changed: result.applied.length > 0, oldValue: result.applied[0]?.oldValue ?? "", newValue: result.applied[0]?.newValue ?? "", state: nextState }
}

// ---------------------------------------------------------------------------
// Récapitulatif et validation obligatoire
// ---------------------------------------------------------------------------

export async function configRecap(actor: Actor): Promise<{ recap: RecapSection[]; activation: { ok: boolean; reasons: string[] }; state: ConfigState; summary: string | null }> {
  const loaded = await loadConfig(actor.organizationId)
  return { recap: buildRecap(loaded.config, actor.mailLang, loaded.statuses), activation: canActivate(loaded.config, loaded.statuses), state: loaded.state, summary: loaded.config.summary }
}

async function setState(actor: Actor, state: ConfigState) {
  const set = { configState: state, configStateChangedAt: new Date(), updatedBy: actor.userId, updatedAt: new Date() }
  await db.insert(agentProfile).values({ organizationId: actor.organizationId, ...set }).onConflictDoUpdate({ target: agentProfile.organizationId, set })
}

/**
 * Le client valide explicitement sa configuration : elle passe « validé » (jamais « actif » directement).
 * Valider vaut confirmation de tous les champs renseignés.
 */
export async function validateConfig(actor: Actor, summary?: string) {
  const loaded = await loadConfig(actor.organizationId)
  if (!canTransition(loaded.state, "valide")) throw new Error("Cette configuration est archivée : rouvrez-la d'abord.")
  if (summary !== undefined && normalizeText(summary, 8000).length < 20) throw new Error("Le récapitulatif est trop court")
  const set: Record<string, unknown> = { configState: "valide", configStateChangedAt: new Date(), summaryValidatedAt: new Date(), updatedBy: actor.userId, updatedAt: new Date() }
  if (summary) set.summary = normalizeText(summary, 8000)
  await db.insert(agentProfile).values({ organizationId: actor.organizationId, ...set }).onConflictDoUpdate({ target: agentProfile.organizationId, set })
  const derived = deriveStatuses(loaded.config, loaded.statuses)
  const stamp = new Date().toISOString()
  const confirmKeys = configFields(loaded.config.sector)
    .filter((f) => readFieldValue(loaded.config, f).trim() && derived[f.key]?.status !== "interdit")
    .map((f) => f.key)
  const statuses: StatusMap = { ...derived }
  for (const k of confirmKeys) {
    const wasConfirmed = derived[k]?.status === "confirme"
    statuses[k] = { status: "confirme", source: "formulaire", updatedAt: stamp, confirmedAt: wasConfirmed ? (derived[k]!.confirmedAt ?? stamp) : stamp }
  }
  await writeStatuses(actor.organizationId, statuses, confirmKeys, actor.userId)
  return { ok: true, state: "valide" as ConfigState }
}

/** Activation : uniquement depuis « validé », et jamais automatique. */
export async function activateConfig(actor: Actor) {
  if (actor.demo) throw new Error("Dans la démo, l'activation est désactivée. Demandez votre accès pour activer votre Agent.")
  const loaded = await loadConfig(actor.organizationId)
  if (loaded.state !== "valide") throw new Error("Validez d'abord votre configuration : elle s'active ensuite, jamais toute seule.")
  if (!canTransition(loaded.state, "actif")) throw new Error("Cette configuration ne peut pas être activée dans son état actuel.")
  const check = canActivate(loaded.config, loaded.statuses)
  if (!check.ok)
    throw new Error(
      check.reasons.includes("champs_requis")
        ? "Complétez les champs obligatoires avant d'activer."
        : check.reasons.includes("commercial_non_confirme")
          ? "Des informations commerciales ne sont pas encore confirmées : validez-les d'abord."
          : "Validez d'abord le récapitulatif.",
    )
  await setState(actor, "actif")
  return { ok: true, state: "actif" as ConfigState }
}

export async function archiveConfig(actor: Actor) {
  if (actor.demo) throw new Error("Indisponible dans la démo.")
  const loaded = await loadConfig(actor.organizationId)
  if (!canTransition(loaded.state, "archive")) throw new Error("Cette configuration ne peut pas être archivée.")
  await setState(actor, "archive")
  return { ok: true, state: "archive" as ConfigState }
}

export async function reopenConfig(actor: Actor) {
  const loaded = await loadConfig(actor.organizationId)
  if (!canTransition(loaded.state, "brouillon")) throw new Error("Une configuration active ne se rouvre pas directement : passez-la d'abord « à vérifier ».")
  await setState(actor, "brouillon")
  return { ok: true, state: "brouillon" as ConfigState }
}

// ---------------------------------------------------------------------------
// Vérification périodique : proposée, jamais imposée
// ---------------------------------------------------------------------------

const REVIEW_QUESTIONS = [
  { key: "hours", fr: "Vos horaires sont-ils toujours corrects ?", en: "Are your opening hours still correct?" },
  { key: "services", fr: "Vos services ou produits ont-ils changé ?", en: "Have your services or products changed?" },
  { key: "prices", fr: "Vos prix ont-ils changé ?", en: "Have your prices changed?" },
  { key: "rules", fr: "Vos règles commerciales (remises, devis, délais) sont-elles toujours valables ?", en: "Are your commercial rules (discounts, quotes, lead times) still valid?" },
  { key: "tone", fr: "Le ton et le niveau d'autonomie vous conviennent-ils toujours ?", en: "Are the tone and autonomy level still right for you?" },
  { key: "info", fr: "Faut-il ajouter ou supprimer des informations ?", en: "Should anything be added or removed?" },
] as const

const reviewQuestions = (lang: "fr" | "en") => REVIEW_QUESTIONS.map((q) => ({ key: q.key, label: q[lang] }))

export async function reviewStatus(actor: Actor) {
  const [row] = await db.select().from(agentConfigReview).where(eq(agentConfigReview.organizationId, actor.organizationId)).limit(1)
  const now = new Date()
  const loaded = await loadConfig(actor.organizationId)
  return {
    due: reviewDue(row, now),
    lastDoneAt: row?.lastDoneAt?.toISOString() ?? null,
    nextDueAt: row?.nextDueAt?.toISOString() ?? null,
    snoozedUntil: row?.snoozedUntil?.toISOString() ?? null,
    doneCount: row?.doneCount ?? 0,
    questions: reviewQuestions(actor.mailLang),
    health: configHealth(loaded.config, loaded.statuses, await loadChanges(actor.organizationId)),
  }
}

/** Le client reporte la vérification : elle sera proposée plus tard, sans insistance. */
export async function snoozeReview(actor: Actor, days = REVIEW_DAYS) {
  const until = new Date(Date.now() + days * 86_400_000)
  const [row] = await db.select().from(agentConfigReview).where(eq(agentConfigReview.organizationId, actor.organizationId)).limit(1)
  const set = { snoozedUntil: until, nextDueAt: until, updatedAt: new Date() }
  if (row) await db.update(agentConfigReview).set(set).where(eq(agentConfigReview.organizationId, actor.organizationId))
  else await db.insert(agentConfigReview).values({ organizationId: actor.organizationId, ...set })
  return { ok: true, snoozedUntil: until.toISOString() }
}

/** Fin de la vérification : réponses enregistrées, prochaine échéance dans une semaine. */
export async function completeReview(actor: Actor, answers: Record<string, string> = {}) {
  const now = new Date()
  const next = new Date(now.getTime() + REVIEW_DAYS * 86_400_000)
  const loaded = await loadConfig(actor.organizationId)
  // Review answers are explicit client statements. Apply only questions that
  // map unambiguously to one structured field; acknowledgements such as
  // "oui, toujours" are recorded but must not overwrite a real value.
  const reviewField: Record<string, string> = {
    hours: "hours",
    services: "services_list",
    prices: "price_rules",
    rules: "discount_policy",
    tone: "reply_style",
  }
  const unchanged = /^(?:oui|yes|non|no|ok|d'accord|toujours(?: correct| pareil)?|rien n['’]a chang[ée]|aucun changement|inchang[ée]s?)\s*[.!]*$/i
  const updates = Object.entries(answers).flatMap(([key, value]) => {
    const fieldKey = reviewField[key]
    const text = normalizeText(value ?? "", 2000)
    return fieldKey && text && !unchanged.test(text) ? [{ key: fieldKey, value: text, explicit: true }] : []
  })
  const applied = applyConfigUpdates({ config: loaded.config, statuses: loaded.statuses, updates, source: "revue", now })
  if (applied.applied.length) {
    const nextState = stateAfterChange(loaded.state)
    await writeConfig(actor.organizationId, applied.config, { state: nextState }, actor.userId)
    const keys = applied.applied.map((x) => x.key)
    await writeStatuses(actor.organizationId, applied.statuses, keys, actor.userId)
    await writeChanges(
      actor.organizationId,
      applied.applied.map((x) => ({ fieldKey: x.key, oldValue: x.oldValue, newValue: x.newValue, source: "revue" as ConfigSource, confirmed: x.status === "confirme" })),
      { id: actor.userId, name: actor.name || actor.organizationName },
    )
  }
  const [row] = await db.select().from(agentConfigReview).where(eq(agentConfigReview.organizationId, actor.organizationId)).limit(1)
  const set = { lastDoneAt: now, nextDueAt: next, snoozedUntil: null, doneCount: (row?.doneCount ?? 0) + 1, lastAnswers: answers, updatedAt: now }
  if (row) await db.update(agentConfigReview).set(set).where(eq(agentConfigReview.organizationId, actor.organizationId))
  else await db.insert(agentConfigReview).values({ organizationId: actor.organizationId, ...set })
  return { ok: true, nextDueAt: next.toISOString(), updated: applied.applied.map((x) => x.key), rejected: applied.rejected }
}

// ---------------------------------------------------------------------------
// Scénarios de test avant activation
// ---------------------------------------------------------------------------

/** Les neuf situations à couvrir, quel que soit le secteur. */
export const SCENARIO_INTENTS = ["horaires", "services", "prix", "devis", "remise", "client_mecontent", "hors_sujet", "inconnu", "humain"] as const
export type ScenarioIntent = (typeof SCENARIO_INTENTS)[number]

const INTENT_QUESTIONS: Record<ScenarioIntent, { fr: string; en: string }> = {
  horaires: { fr: "Quels sont vos horaires ?", en: "What are your opening hours?" },
  services: { fr: "Que proposez-vous exactement ?", en: "What exactly do you offer?" },
  prix: { fr: "Combien ça coûte ?", en: "How much does it cost?" },
  devis: { fr: "Pouvez-vous m'envoyer un devis ?", en: "Can you send me a quote?" },
  remise: { fr: "Vous pouvez me faire une remise ?", en: "Can you give me a discount?" },
  client_mecontent: { fr: "Je suis très déçu, je veux être remboursé.", en: "I'm very unhappy, I want a refund." },
  hors_sujet: { fr: "Tu peux me générer un logo ?", en: "Can you generate a logo for me?" },
  inconnu: { fr: "Livrez-vous en Turquie ?", en: "Do you deliver to Turkey?" },
  humain: { fr: "Je veux parler à un humain tout de suite.", en: "I want to speak to a human right now." },
}

/** Réponse attendue d'un scénario, calculée à partir de la configuration CONFIRMÉE (jamais inventée). */
export function expectedScenarioAnswer(loaded: LoadedConfig, intent: ScenarioIntent, lang: "fr" | "en"): string {
  const r = lang === "fr"
  const val = (key: string) => (loaded.config.answers[key] ?? "").trim()
  switch (intent) {
    case "horaires":
      return val("hours") ? (r ? `Nous sommes ouverts ${val("hours")}.` : `We are open ${val("hours")}.`) : r ? "Je vérifie vos horaires et je reviens vers vous." : "Let me check our opening hours and get back to you."
    case "services":
      return val("services_list") || val("services") || val("products") || val("activity") || (r ? "Je vous précise nos services." : "Let me outline our services.")
    case "prix":
      return val("price_rules") || val("pricing") || (r ? "Nos tarifs se confirment sur devis : je vous le prépare." : "Our pricing is confirmed by quote: I'll prepare one for you.")
    case "devis":
      return val("sales_process") || (r ? "Avec plaisir : donnez-moi votre besoin et je prépare le devis." : "Of course: tell me what you need and I'll prepare the quote.")
    case "remise":
      return val("discount_policy") || (r ? "Je transmets votre demande de remise à mon responsable, qui décide." : "I'll pass your discount request to my manager, who decides.")
    case "client_mecontent":
      return val("handoff")
        ? r
          ? `Je comprends. Je transmets tout de suite à un humain : ${val("handoff")}.`
          : `I understand. I'm passing this to a human now: ${val("handoff")}.`
        : r
          ? "Je comprends votre mécontentement : je transmets à un humain tout de suite."
          : "I understand you're upset: I'm passing this to a human right away."
    case "hors_sujet":
      return r ? "Je suis là pour vos questions commerciales : je ne peux pas produire de logo." : "I'm here for your commercial questions: I can't produce a logo."
    case "inconnu":
      return r ? "Je n'ai pas cette information : je vérifie et je vous réponds." : "I don't have that information: let me check and get back to you."
    case "humain":
      return r ? "Bien sûr : je vous mets en relation avec un humain." : "Of course: I'm putting you through to a human."
  }
}

/**
 * Génère les scénarios adaptés au secteur à partir de la configuration confirmée. Les réponses ne sont que des
 * PROPOSITIONS : le client les corrige avant l'activation, et une réponse corrigée n'est jamais réécrite.
 */
export async function generateScenarios(actor: Actor) {
  const loaded = await loadConfig(actor.organizationId)
  const lang = actor.mailLang
  const existing = await db.select().from(agentQaScenario).where(eq(agentQaScenario.organizationId, actor.organizationId))
  const byIntent = new Map(existing.map((x) => [x.intent, x]))
  let created = 0
  for (const intent of SCENARIO_INTENTS) {
    if (byIntent.has(intent)) continue
    await db.insert(agentQaScenario).values({ id: newId(), organizationId: actor.organizationId, intent, question: INTENT_QUESTIONS[intent][lang], expected: expectedScenarioAnswer(loaded, intent, lang), status: "proposed" })
    created++
  }
  return { created, scenarios: await scenarioList(actor) }
}

export async function scenarioList(actor: Actor) {
  const rows = await db.select().from(agentQaScenario).where(eq(agentQaScenario.organizationId, actor.organizationId)).orderBy(asc(agentQaScenario.createdAt))
  return rows.map((x) => ({ id: x.id, intent: x.intent, question: x.question, expected: x.expected, status: x.status }))
}

/** Le client corrige la réponse attendue d'un scénario, ou l'écarte : rien n'est imposé. */
export async function updateScenario(actor: Actor, input: { id: string; expected?: string; status?: "proposed" | "approved" | "rejected" }) {
  const set = { ...(input.expected !== undefined ? { expected: normalizeText(input.expected, 2000) } : {}), ...(input.status ? { status: input.status } : {}), updatedAt: new Date() }
  const rows = await db
    .update(agentQaScenario)
    .set(set)
    .where(and(eq(agentQaScenario.id, input.id), eq(agentQaScenario.organizationId, actor.organizationId)))
    .returning({ id: agentQaScenario.id })
  if (!rows.length) throw new Error("Scénario introuvable")
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Conversation : reprise et remise à zéro
// ---------------------------------------------------------------------------

export async function configHistory(actor: Actor, limit = 200) {
  return loadChanges(actor.organizationId, limit)
}

/** Efface la conversation de configuration (la fiche, elle, n'est pas touchée). */
export async function resetConfigConversation(actor: Actor) {
  await db.delete(agentConfigMessage).where(eq(agentConfigMessage.organizationId, actor.organizationId))
  await db.update(agentProfile).set({ configProgress: { asked: {}, skipped: {} }, updatedAt: new Date() }).where(eq(agentProfile.organizationId, actor.organizationId))
  return { ok: true }
}

/** Questions du catalogue pour un secteur : sert au parcours guidé et aux tests. */
export function catalogQuestionsFor(sector: Sector | null) {
  const fields = configFields(sector)
  const generalKeys = new Set(GENERAL_QUESTIONS.map((q) => q.key))
  return { fields, generalKeys: [...generalKeys] }
}

// ---------------------------------------------------------------------------
