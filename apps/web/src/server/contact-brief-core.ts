// DOSSIER COMMERCIAL VIVANT d'un contact : ce qu'il cherche, ce qu'il a déjà dit, ce qu'on lui a promis, ce qui attend une validation, la prochaine action.
// Module pur (aucun accès base, aucun réseau) : validation des mises à jour proposées par le modèle, fusion avec l'existant, mise en forme pour l'Agent.
// Principes : le modèle PROPOSE la mise à jour, le logiciel la borne et la valide ; les DATES des promesses sont posées par le logiciel ;
// une réponse du modèle vide ou invalide n'efface jamais le dossier.

import { ago, dd } from "./contact-facts-core.ts"

export type Promise_ = { text: string; since: string; done: boolean }
/** D'où vient un fait de `known` : dit par le client lui-même, donnée déjà connue du CRM, supposition de l'Agent, ou corrigé par le propriétaire.
 * Jamais calculé : c'est le modèle qui le déclare (sauf "proprietaire", posé par le logiciel sur une correction manuelle). */
export type KnownSource = "client" | "crm" | "deduit" | "proprietaire"
export type KnownFact = { text: string; source: KnownSource }
/** "" = pas encore évoqué ; decisionMaker : "oui" | "non" | "". */
export type Brief = {
  wants: string
  known: KnownFact[]
  promises: Promise_[]
  pending: string[]
  nextAction: string
  editedByOwner: boolean
  budget: string
  timeline: string
  decisionMaker: string
}

export const BRIEF_LIMITS = { wants: 400, nextAction: 300, known: 12, knownChars: 140, promises: 8, promiseChars: 180, pending: 6, pendingChars: 180, budget: 80, timeline: 80, decisionMaker: 10 }

export const emptyBrief = (): Brief => ({ wants: "", known: [], promises: [], pending: [], nextAction: "", editedByOwner: false, budget: "", timeline: "", decisionMaker: "" })
export const isEmptyBrief = (b: Brief) => !b.wants && !b.known.length && !b.promises.length && !b.pending.length && !b.nextAction && !b.budget && !b.timeline && !b.decisionMaker

/** Température du prospect (chaud / tiède / froid) : calculée par le LOGICIEL, jamais par le modèle seul.
 * Signaux BANT comptés (budget, délai évoqués, décideur confirmé) + étape de l'opportunité + fraîcheur du contact.
 * Pure (aucun accès base) : `daysSinceLastContact` et `dealStage` sont fournis par l'appelant. */
export type Temperature = "chaud" | "tiede" | "froid"
const ADVANCED_STAGES = new Set(["Qualification", "Proposition", "Négociation"])
export function leadTemperature(input: { budget: string; timeline: string; decisionMaker: string; dealStage: string | null; daysSinceLastContact: number | null }): Temperature {
  const signals = (input.budget.trim() ? 1 : 0) + (input.timeline.trim() ? 1 : 0) + (input.decisionMaker.trim().toLowerCase() === "oui" ? 1 : 0)
  const advanced = !!input.dealStage && ADVANCED_STAGES.has(input.dealStage)
  const stale = input.daysSinceLastContact !== null && input.daysSinceLastContact > 30
  let t: Temperature = signals >= 2 && advanced ? "chaud" : signals >= 1 || advanced ? "tiede" : "froid"
  if (stale && t === "chaud") t = "tiede"
  else if (stale && t === "tiede") t = "froid"
  return t
}

/** Texte court, sans chevrons ni retours à la ligne (jamais d'injection de balises dans le prompt). */
const clip = (v: unknown, n: number) => String(v ?? "").split(String.fromCharCode(0)).join("").replace(/[<>\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n)

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^\p{L}\p{N} ]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2),
  )
/** Deux formulations de la même promesse : recouvrement des mots ≥ 60 %. */
export const sameText = (a: string, b: string) => {
  const A = words(a)
  const B = words(b)
  if (!A.size || !B.size) return a.trim().toLowerCase() === b.trim().toLowerCase()
  let common = 0
  for (const w of A) if (B.has(w)) common++
  return common / Math.min(A.size, B.size) >= 0.6
}

/** Chaque entrée (chaînes) bornée, dédoublonnée ; ordre conservé. */
const strings = (v: unknown, max: number, chars: number): string[] => {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const x of v) {
    const t = clip(x, chars)
    if (t && !out.some((o) => sameText(o, t) && o.toLowerCase() === t.toLowerCase())) out.push(t)
    if (out.length >= max) break
  }
  return out
}

const ALL_KNOWN_SOURCES = new Set<KnownSource>(["client", "crm", "deduit", "proprietaire"])
/** "proprietaire" n'est JAMAIS une source que le modèle peut déclarer lui-même : elle n'est posée que par le logiciel, sur une correction manuelle (knownFromOwnerText). */
const MODEL_KNOWN_SOURCES = new Set<KnownSource>(["client", "crm", "deduit"])
/** Une source hors liste, ou absente (ex. ancienne donnée en base écrite avant cette fonctionnalité) : jamais affirmée "client" par défaut — "deduit" est le choix honnête quand la provenance n'est pas sûre. */
const asModelKnownSource = (v: unknown): KnownSource => (typeof v === "string" && MODEL_KNOWN_SOURCES.has(v as KnownSource) ? (v as KnownSource) : "deduit")
const asStoredKnownSource = (v: unknown): KnownSource => (typeof v === "string" && ALL_KNOWN_SOURCES.has(v as KnownSource) ? (v as KnownSource) : "deduit")

/** Faits proposés par le modèle : {text, source}[], bornés et dédoublonnés sur le texte (source non comparée). */
const knownFacts = (v: unknown, max: number, chars: number): KnownFact[] => {
  if (!Array.isArray(v)) return []
  const out: KnownFact[] = []
  for (const x of v) {
    if (!x || typeof x !== "object") continue
    const text = clip((x as { text?: unknown }).text, chars)
    if (text && !out.some((o) => sameText(o.text, text) && o.text.toLowerCase() === text.toLowerCase())) out.push({ text, source: asModelKnownSource((x as { source?: unknown }).source) })
    if (out.length >= max) break
  }
  return out
}

/** Lu en base : accepte aussi l'ANCIEN format (simples chaînes, écrites avant cette fonctionnalité) sans planter, en "deduit" (provenance inconnue). */
const knownFactsFromRow = (v: unknown, max: number, chars: number): KnownFact[] => {
  if (!Array.isArray(v)) return []
  const out: KnownFact[] = []
  for (const x of v) {
    const text = clip(typeof x === "string" ? x : (x as { text?: unknown } | null)?.text, chars)
    if (text) out.push({ text, source: typeof x === "string" ? "deduit" : asStoredKnownSource((x as { source?: unknown }).source) })
    if (out.length >= max) break
  }
  return out
}

/** Correction du propriétaire (texte libre, une ligne par fait) : toujours marquée "proprietaire" (jamais calculée), bornée et dédoublonnée. */
const knownFromOwnerText = (v: string[], max: number, chars: number): KnownFact[] => {
  const out: KnownFact[] = []
  for (const raw of v) {
    const text = clip(raw, chars)
    if (text && !out.some((o) => sameText(o.text, text) && o.text.toLowerCase() === text.toLowerCase())) out.push({ text, source: "proprietaire" })
    if (out.length >= max) break
  }
  return out
}

export type BriefUpdate = { wants?: unknown; known?: unknown; promises?: unknown; pending?: unknown; next_action?: unknown; budget?: unknown; timeline?: unknown; decision_maker?: unknown }

/**
 * Applique la mise à jour proposée par le modèle au dossier existant.
 * - wants / next_action : la nouvelle valeur si elle n'est pas vide (next_action vide = « rien à faire », accepté).
 * - known : la liste proposée ; si le modèle renvoie une liste vide alors qu'il existait des faits, on garde l'existant (jamais d'effacement par erreur).
 * - promises : une promesse existante non reprise est CONSERVÉE (le modèle ne peut pas l'oublier) ; elle n'est close que si le modèle la reprend avec done = true.
 *   La date `since` d'une promesse reprise est celle d'origine ; une nouvelle promesse reçoit `now`.
 * - pending : la liste proposée remplace l'ancienne (une validation obtenue disparaît).
 */
export function applyBriefUpdate(prev: Brief, raw: unknown, now: Date): Brief {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return prev
  const u = raw as BriefUpdate
  const L = BRIEF_LIMITS

  const wants = clip(u.wants, L.wants) || prev.wants
  const nextAction = "next_action" in u ? clip(u.next_action, L.nextAction) : prev.nextAction
  const proposedKnown = knownFacts(u.known, L.known, L.knownChars)
  const known = proposedKnown.length || !prev.known.length ? proposedKnown : prev.known

  // Promesses
  const proposed: { text: string; done: boolean }[] = []
  if (Array.isArray(u.promises)) {
    for (const p of u.promises) {
      if (!p || typeof p !== "object") continue
      const text = clip((p as { text?: unknown }).text, L.promiseChars)
      if (text) proposed.push({ text, done: !!(p as { done?: unknown }).done })
    }
  }
  const promises: Promise_[] = []
  for (const p of proposed) {
    const old = prev.promises.find((x) => sameText(x.text, p.text))
    promises.push({ text: old ? old.text : p.text, since: old ? old.since : now.toISOString(), done: old?.done && !p.done ? true : p.done })
  }
  for (const old of prev.promises) if (!old.done && !promises.some((p) => sameText(p.text, old.text))) promises.push(old) // jamais oubliée
  // Les promesses déjà tenues ne s'accumulent pas : on garde les 3 dernières, puis toutes celles en cours.
  const open = promises.filter((p) => !p.done)
  const closed = promises.filter((p) => p.done).slice(-3)
  const bounded = [...open, ...closed].slice(0, L.promises)

  const pending = Array.isArray(u.pending) ? strings(u.pending, L.pending, L.pendingChars) : prev.pending

  // BANT : une valeur non vide remplace l'ancienne ; vide = rien de nouveau, on garde ce qu'on savait déjà (jamais d'oubli).
  const budget = clip(u.budget, L.budget) || prev.budget
  const timeline = clip(u.timeline, L.timeline) || prev.timeline
  const dm = clip(u.decision_maker, L.decisionMaker).toLowerCase()
  const decisionMaker = dm === "oui" || dm === "non" ? dm : prev.decisionMaker

  return { wants, known, promises: bounded, pending, nextAction, editedByOwner: prev.editedByOwner, budget, timeline, decisionMaker }
}

/** Dossier lu en base (jsonb) → objet sûr, même si les données sont abîmées. */
export function briefFromRow(
  r:
    | {
        wants?: unknown
        known?: unknown
        promises?: unknown
        pending?: unknown
        next_action?: unknown
        nextAction?: unknown
        edited_by_owner?: unknown
        editedByOwner?: unknown
        budget?: unknown
        timeline?: unknown
        decision_maker?: unknown
        decisionMaker?: unknown
      }
    | null
    | undefined,
): Brief {
  if (!r) return emptyBrief()
  const L = BRIEF_LIMITS
  const promises: Promise_[] = []
  if (Array.isArray(r.promises))
    for (const p of r.promises) {
      const t = clip((p as { text?: unknown })?.text, L.promiseChars)
      const since = String((p as { since?: unknown })?.since ?? "")
      if (t && !Number.isNaN(Date.parse(since))) promises.push({ text: t, since, done: !!(p as { done?: unknown }).done })
    }
  const dm = clip(r.decision_maker ?? r.decisionMaker, L.decisionMaker).toLowerCase()
  return {
    wants: clip(r.wants, L.wants),
    known: knownFactsFromRow(r.known, L.known, L.knownChars),
    promises: promises.slice(0, L.promises),
    pending: strings(r.pending, L.pending, L.pendingChars),
    nextAction: clip(r.next_action ?? r.nextAction, L.nextAction),
    editedByOwner: !!(r.edited_by_owner ?? r.editedByOwner),
    budget: clip(r.budget, L.budget),
    timeline: clip(r.timeline, L.timeline),
    decisionMaker: dm === "oui" || dm === "non" ? dm : "",
  }
}

/** Bloc <dossier_commercial> donné à l'Agent avant sa réponse. Chaîne vide si le dossier est vide. */
export function formatBrief(b: Brief, now: Date, updatedAt?: Date | null): string {
  if (isEmptyBrief(b)) return ""
  const L: string[] = []
  if (b.wants) L.push(`Ce qu'il cherche : ${b.wants}`)
  if (b.known.length) L.push(`Ce qu'il nous a déjà dit : ${b.known.map((k) => k.text).join(" ; ")}`)
  if (b.budget) L.push(`Budget évoqué : ${b.budget}`)
  if (b.timeline) L.push(`Délai souhaité : ${b.timeline}`)
  if (b.decisionMaker === "oui") L.push("C'est lui/elle qui décide.")
  else if (b.decisionMaker === "non") L.push("Il/elle doit en référer à quelqu'un d'autre avant de décider.")
  const open = b.promises.filter((p) => !p.done)
  const done = b.promises.filter((p) => p.done)
  if (open.length) {
    L.push("Promesses faites et PAS ENCORE TENUES :")
    for (const p of open) L.push(`- « ${p.text} » (promis le ${dd(new Date(p.since))}, ${ago(new Date(p.since), now)})`)
  }
  if (done.length) L.push(`Promesses déjà tenues : ${done.map((p) => `« ${p.text} »`).join(" ; ")}`)
  if (b.pending.length) L.push(`En attente d'une validation : ${b.pending.join(" ; ")}`)
  if (b.nextAction) L.push(`Prochaine action utile : ${b.nextAction}`)
  if (b.editedByOwner) L.push("(Ce dossier a été corrigé par le propriétaire : fais-lui confiance.)")
  if (updatedAt) L.push(`Dossier mis à jour ${ago(updatedAt, now)}.`)
  return `<dossier_commercial>\n${L.join("\n")}\n</dossier_commercial>`
}

/** Schéma (JSON strict) du champ « brief » demandé au modèle avec chaque réponse. */
export const BRIEF_SCHEMA = {
  type: "object",
  properties: {
    wants: { type: "string", description: "Ce que cette personne cherche, en une phrase (reprends ses mots). Garde l'ancienne valeur si rien n'a changé." },
    known: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string", description: "Le fait, en faits courts (ex. « Turquie en juillet », « 4 personnes », « budget 800 TND »)." },
          source: {
            type: "string",
            enum: ["client", "crm", "deduit"],
            description:
              "'client' SEULEMENT si cette personne l'a dit elle-même, dans la conversation ou avant. 'crm' si ça vient des faits datés ou du dossier déjà fournis (devis, appels, historique), pas de ce qu'elle a dit. 'deduit' si c'est une supposition de ta part, non confirmée explicitement. Ne mets JAMAIS 'client' si tu ne l'as pas entendue le dire.",
          },
        },
        required: ["text", "source"],
        additionalProperties: false,
      },
      description: "Ce qu'elle t'a déjà dit ou ce que tu sais d'elle, avec la source de CHAQUE fait. Liste complète à jour, 12 au plus.",
    },
    promises: {
      type: "array",
      description: "Promesses faites à cette personne par toi ou par l'équipe (ex. « revenir avec la remise », « envoyer le devis »). Reprends celles du dossier ; mets done = true quand elle est tenue. Ajoute celle que tu viens de faire.",
      items: { type: "object", properties: { text: { type: "string" }, done: { type: "boolean" } }, required: ["text", "done"], additionalProperties: false },
    },
    pending: { type: "array", items: { type: "string" }, description: "Ce qui attend une validation (accord du responsable, réponse du client…). Vide si rien n'attend." },
    next_action: { type: "string", description: "La prochaine action utile, en une phrase (vide si rien à faire)." },
    budget: { type: "string", description: "Budget évoqué par le client, dans ses mots (ex. « environ 500 TND », « pas de limite précise »). Vide si jamais évoqué dans la conversation — n'invente rien, ne devine jamais un chiffre. Garde l'ancienne valeur si rien de nouveau." },
    timeline: { type: "string", description: "Quand il veut démarrer ou obtenir le résultat (ex. « avant fin décembre », « pas pressé »). Vide si jamais évoqué." },
    decision_maker: { type: "string", enum: ["oui", "non", ""], description: "'oui' si CETTE personne peut décider seule d'acheter, 'non' si elle doit en référer à quelqu'un d'autre (associé, conjoint, direction, service achats), '' si tu ne sais pas encore. Ne le déduis que d'une phrase claire du client, jamais d'une supposition." },
  },
  required: ["wants", "known", "promises", "pending", "next_action", "budget", "timeline", "decision_maker"],
  additionalProperties: false,
}

export type OwnerEdit = { wants?: string; known?: string[]; pending?: string[]; nextAction?: string; promises?: { text: string; done: boolean }[]; budget?: string; timeline?: string; decisionMaker?: string }

/**
 * Correction à la main par le propriétaire : ce qu'il envoie REMPLACE le dossier (il peut vider une liste, supprimer une promesse).
 * Les dates des promesses conservées restent celles d'origine ; le dossier est marqué « corrigé par le propriétaire ».
 */
export function applyOwnerEdit(prev: Brief, edit: OwnerEdit, now: Date): Brief {
  const L = BRIEF_LIMITS
  const promises = edit.promises
    ? edit.promises
        .map((p) => ({ text: clip(p.text, L.promiseChars), done: !!p.done }))
        .filter((p) => p.text)
        .slice(0, L.promises)
        .map((p) => {
          const old = prev.promises.find((x) => sameText(x.text, p.text))
          return { text: p.text, since: old ? old.since : now.toISOString(), done: p.done }
        })
    : prev.promises
  const dm = edit.decisionMaker !== undefined ? clip(edit.decisionMaker, L.decisionMaker).toLowerCase() : prev.decisionMaker
  return {
    wants: edit.wants !== undefined ? clip(edit.wants, L.wants) : prev.wants,
    known: edit.known ? knownFromOwnerText(edit.known, L.known, L.knownChars) : prev.known,
    promises,
    pending: edit.pending ? strings(edit.pending, L.pending, L.pendingChars) : prev.pending,
    nextAction: edit.nextAction !== undefined ? clip(edit.nextAction, L.nextAction) : prev.nextAction,
    editedByOwner: true,
    budget: edit.budget !== undefined ? clip(edit.budget, L.budget) : prev.budget,
    timeline: edit.timeline !== undefined ? clip(edit.timeline, L.timeline) : prev.timeline,
    decisionMaker: dm === "oui" || dm === "non" ? dm : "",
  }
}
