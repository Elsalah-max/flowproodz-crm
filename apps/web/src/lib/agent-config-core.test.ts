// Lancer : node --test src/lib/agent-config-core.test.ts   (depuis apps/web)
// Configuration conversationnelle : écriture dans la MÊME configuration que le formulaire, statuts, sécurité commerciale,
// progression, récapitulatif, santé de la configuration, activation et qualité des réponses.
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  applyConfigUpdates,
  alreadyGreeted,
  buildRecap,
  canActivate,
  canTransition,
  configHealth,
  configProgress,
  countSentences,
  deriveStatuses,
  emptyConfig,
  enforceReplyQuality,
  nextQuestions,
  normalizeText,
  sameValue,
  stateAfterChange,
} from "./agent-config-core.ts"
import type { ConfigSnapshot, StatusMap } from "./agent-config-core.ts"
import { configFields, isCommercialKey, isPrivateKey } from "./agent-config-fields.ts"
import { SECTORS } from "./agent-profile.ts"

const base = (patch: Partial<ConfigSnapshot> = {}): ConfigSnapshot => ({ ...emptyConfig(), ...patch })

test("Le catalogue reprend TOUS les champs existants et ajoute les nouveaux : aucun champ n'est perdu", () => {
  const keys = configFields("agence_services").map((f) => f.key)
  // Champs déjà présents avant cette fonctionnalité (formulaire « Former »).
  for (const k of ["sector", "tone", "languages", "activity", "customers", "zones", "hours", "contact", "sales_process", "conditions", "handoff", "appt_hours", "brand_style", "brand_forbidden", "brand_signature", "never", "services", "pricing", "delays"])
    assert.ok(keys.includes(k), `champ existant manquant : ${k}`)
  // Champs demandés par le parcours conversationnel.
  for (const k of ["availability_mode", "greeting", "reply_style", "services_list", "price_rules", "discount_policy", "lead_times", "forbidden_info", "autonomy_level", "allowed_actions", "approval_actions"])
    assert.ok(keys.includes(k), `nouveau champ manquant : ${k}`)
  assert.equal(new Set(keys).size, keys.length, "aucun doublon de clé")
  assert.equal(keys[0], "sector", "le secteur est demandé en premier")
})

test("Chaque secteur a son propre catalogue : les questions de métier suivent le secteur", () => {
  const immo = configFields("immobilier").map((f) => f.key)
  const voyages = configFields("voyages").map((f) => f.key)
  assert.ok(immo.includes("property_types") && !immo.includes("destinations"))
  assert.ok(voyages.includes("destinations") && !voyages.includes("property_types"))
  for (const s of SECTORS) assert.ok(configFields(s).length > 0, `catalogue vide pour ${s}`)
})

test("Une réponse simple remplit le bon champ, sans en inventer d'autres", () => {
  const r = applyConfigUpdates({
    config: base({ sector: "agence_services" }),
    statuses: {},
    source: "conversation",
    updates: [{ key: "hours", value: "Nous sommes ouverts du lundi au vendredi de 9 h à 18 h.", explicit: true }],
  })
  assert.equal(r.applied.length, 1)
  assert.equal(r.config.answers.hours, "Nous sommes ouverts du lundi au vendredi de 9 h à 18 h.")
  assert.equal(r.applied[0]!.status, "confirme")
  assert.deepEqual(r.rejected, [])
  // Aucun autre champ n'a été touché.
  for (const f of configFields("agence_services").filter((x) => x.key !== "hours")) assert.equal(r.config.answers[f.key] ?? "", "")
})

test("Information commerciale NON dite explicitement : jamais écrite (on ne devine pas un prix)", () => {
  const r = applyConfigUpdates({
    config: base({ sector: "agence_services" }),
    statuses: {},
    source: "agent",
    updates: [{ key: "price_rules", value: "à partir de 1 500 TND par mois", confidence: "unsure" }],
  })
  assert.equal(r.applied.length, 0)
  assert.deepEqual(r.rejected, [{ key: "price_rules", reason: "commercial_non_confirme" }])
  assert.equal(r.config.answers.price_rules ?? "", "", "rien n'est écrit")
  // Dite explicitement par le client : elle est écrite.
  const ok = applyConfigUpdates({
    config: base({ sector: "agence_services" }),
    statuses: {},
    source: "conversation",
    updates: [{ key: "price_rules", value: "sur devis, envoyé sous 48 h", explicit: true }],
  })
  assert.equal(ok.config.answers.price_rules, "sur devis, envoyé sous 48 h")
})

test("Les champs commerciaux et privés sont bien identifiés", () => {
  for (const k of ["price_rules", "discount_policy", "lead_times", "autonomy_level", "allowed_actions", "approval_actions"]) assert.equal(isCommercialKey(k), true, k)
  for (const k of ["forbidden_info", "brand_forbidden", "never"]) assert.equal(isPrivateKey(k), true, k)
  assert.equal(isCommercialKey("hours"), false)
})

test("Valeurs invalides ou inconnues : refusées, la configuration ne bouge pas", () => {
  const r = applyConfigUpdates({
    config: base({ sector: "agence_services" }),
    statuses: {},
    source: "conversation",
    updates: [
      { key: "champ_qui_nexiste_pas", value: "x", explicit: true },
      { key: "hours", value: "   ", explicit: true },
      { key: "tone", value: "ton_inconnu", explicit: true },
      { key: "languages", value: "klingon", explicit: true },
    ],
  })
  assert.equal(r.applied.length, 0)
  assert.deepEqual(
    r.rejected.map((x) => x.reason).sort(),
    ["inconnu", "vide", "invalide", "invalide"].sort(),
  )
  assert.equal(r.config.tone, "vous_chaleureux")
  assert.deepEqual(r.config.languages, ["fr"])
})

test("Secteur, ton et langues passent par les mêmes champs structurés que le formulaire", () => {
  const r = applyConfigUpdates({
    config: base(),
    statuses: {},
    source: "conversation",
    updates: [
      { key: "sector", value: "immobilier", explicit: true },
      { key: "tone", value: "vous_formel", explicit: true },
      { key: "languages", value: "fr, ar", explicit: true },
    ],
  })
  assert.equal(r.config.sector, "immobilier")
  assert.equal(r.config.tone, "vous_formel")
  assert.deepEqual(r.config.languages, ["fr", "ar"])
})

test("Correction en conversation : la nouvelle valeur remplace l'ancienne, l'ancienne est conservée pour l'historique", () => {
  const config = base({ sector: "immobilier", answers: { hours: "Lun-Ven 9 h – 18 h" } })
  const r = applyConfigUpdates({ config, statuses: {}, source: "conversation", updates: [{ key: "hours", value: "Lun-Sam 8 h – 17 h", explicit: true }] })
  assert.equal(r.config.answers.hours, "Lun-Sam 8 h – 17 h")
  assert.equal(r.applied[0]!.oldValue, "Lun-Ven 9 h – 18 h", "l'ancienne valeur est transmise pour l'historique")
  assert.equal(r.applied[0]!.contradiction, true, "le changement est signalé comme une correction")
})

test("Une valeur proposée par l'Agent puis contredite passe « à vérifier »", () => {
  const first = applyConfigUpdates({ config: base({ sector: "btp" }), statuses: {}, source: "agent", updates: [{ key: "zones", value: "Tunis" }] })
  assert.equal(first.statuses.zones!.status, "propose", "l'Agent propose, le client n'a pas confirmé")
  const second = applyConfigUpdates({ config: first.config, statuses: first.statuses, source: "agent", updates: [{ key: "zones", value: "Sousse" }] })
  assert.equal(second.statuses.zones!.status, "a_verifier", "une valeur proposée qui change doit être vérifiée")
  const confirmed = applyConfigUpdates({ config: second.config, statuses: second.statuses, source: "conversation", updates: [{ key: "zones", value: "Sousse et Monastir", explicit: true }] })
  assert.equal(confirmed.statuses.zones!.status, "confirme")
  assert.ok(confirmed.statuses.zones!.confirmedAt)
})

test("Une valeur présente sans statut n'a jamais été confirmée : elle s'affiche « proposé »", () => {
  const config = base({ sector: "sante", answers: { hours: "9 h – 17 h" } })
  const st = deriveStatuses(config, {})
  assert.equal(st.hours!.status, "propose")
  // Un champ privé renseigné est marqué « interdit ou privé ».
  const withPrivate = base({ sector: "sante", answers: { forbidden_info: "nos marges" } })
  assert.equal(deriveStatuses(withPrivate, {}).forbidden_info!.status, "interdit")
})

test("Progression : les questions arrivent par petits groupes, jamais toutes d'un coup", () => {
  const vide = base()
  const next = nextQuestions(vide, { max: 2 })
  assert.equal(next.length, 2, "deux questions au plus")
  assert.equal(next[0]!.key, "sector", "le secteur d'abord")
  // Une fois le secteur connu et les questions déjà posées écartées, on avance.
  const config = base({ sector: "voyages" })
  const filled = base({ sector: "voyages", answers: { activity: "Agence de voyages", customers: "Familles" } })
  const asked = ["sector", "activity"]
  const after = nextQuestions(filled, { asked, max: 2 })
  assert.ok(!after.some((f) => f.key === "sector"))
  assert.ok(after.every((f) => !asked.includes(f.key)))
  const p = configProgress(config)
  assert.ok(p.pct >= 0 && p.pct <= 100)
  assert.ok(p.missing.includes("activity"), "les champs requis manquants sont listés")
})

test("Récapitulatif : regroupé par thème, avec un statut par ligne", () => {
  const config = base({
    sector: "agence_services",
    answers: { activity: "Agence marketing digital", hours: "Lun-Ven 9 h – 18 h", forbidden_info: "nos marges", handoff: "réclamation", autonomy_level: "validation" },
    summaryValidated: true,
  })
  const sections = buildRecap(config, "fr")
  const titles = sections.map((s) => s.title)
  for (const t of ["Identité", "Services et produits", "Horaires", "Prix et règles de devis", "Ton et langues", "Règles, actions et transfert à un humain"]) assert.ok(titles.includes(t), `section manquante : ${t}`)
  const all = sections.flatMap((s) => s.items)
  const hours = all.find((i) => i.key === "hours")!
  assert.equal(hours.value, "Lun-Ven 9 h – 18 h")
  assert.equal(all.find((i) => i.key === "forbidden_info")!.status, "interdit")
  assert.equal(all.find((i) => i.key === "activity")!.status, "propose", "valeur jamais confirmée")
})

test("Santé de la configuration : champs incomplets, anciens, contradictoires, jamais confirmés, changements récents", () => {
  const now = new Date("2026-12-15T12:00:00.000Z")
  const config = base({ sector: "immobilier", answers: { activity: "Agence immobilière", hours: "9 h – 18 h" } })
  const statuses: StatusMap = {
    hours: { status: "confirme", source: "formulaire", updatedAt: "2026-01-01T00:00:00.000Z", confirmedAt: "2026-01-01T00:00:00.000Z" },
    activity: { status: "a_verifier", source: "agent", updatedAt: "2026-12-14T00:00:00.000Z", confirmedAt: null },
  }
  const health = configHealth(
    config,
    statuses,
    [{ fieldKey: "hours", oldValue: "8 h – 17 h", newValue: "9 h – 18 h", source: "conversation", authorName: "Mohamed", confirmed: true, createdAt: "2026-12-12T00:00:00.000Z" }],
    now,
  )
  assert.ok(health.incomplete.includes("customers"), "champ requis manquant signalé")
  assert.ok(health.stale.includes("hours"), "information ancienne signalée")
  assert.ok(health.contradictions.includes("activity"), "valeur à vérifier signalée")
  assert.ok(health.neverConfirmed.includes("customers") === false, "champ vide : pas « jamais confirmé » mais incomplet")
  assert.equal(health.recentChanges.length, 1)
  assert.equal(health.recentChanges[0]!.authorName, "Mohamed")
})

test("Activation : impossible tant que des champs requis manquent ou que le récapitulatif n'est pas validé", () => {
  const empty = canActivate(base({ sector: "sante" }), {})
  assert.equal(empty.ok, false)
  assert.ok(empty.reasons.includes("champs_requis"))
  assert.ok(empty.reasons.includes("recapitulatif_non_valide"))
  const complete = base({
    sector: "sante",
    summaryValidated: true,
    answers: { activity: "Cabinet dentaire", customers: "Particuliers", sales_process: "demande → rdv", specialties: "soins", appointments: "téléphone" },
  })
  const statuses = deriveStatuses(complete, {})
  assert.equal(canActivate(complete, statuses).ok, true)
  // Une information commerciale seulement « proposée » bloque l'activation.
  const withProposal = { ...complete, answers: { ...complete.answers, price_rules: "sur devis" } }
  const r = canActivate(withProposal, deriveStatuses(withProposal, {}))
  assert.equal(r.ok, false)
  assert.ok(r.reasons.includes("commercial_non_confirme"))
})

test("Cycle de vie : jamais d'activation automatique, et une config validée repasse « à vérifier » si elle change", () => {
  assert.equal(canTransition("brouillon", "actif"), false, "on ne saute pas directement à « actif »")
  assert.equal(canTransition("valide", "actif"), true)
  assert.equal(canTransition("actif", "archive"), true)
  assert.equal(stateAfterChange("valide"), "a_verifier")
  assert.equal(stateAfterChange("actif"), "actif", "une config active n'est pas coupée par une modification")
  assert.equal(stateAfterChange("brouillon"), "brouillon")
})

test("Qualité des réponses : 1 à 3 phrases, pas de longue introduction répétée", () => {
  const long = "Je suis l'Agent de Proodz. Voici une première phrase. Voici une deuxième phrase. Voici une troisième phrase. Et une quatrième inutile."
  const short = enforceReplyQuality(long, { alreadyIntroduced: true })
  assert.ok(countSentences(short) <= 3, short)
  assert.ok(!short.startsWith("Je suis l'Agent"), "la présentation n'est pas répétée")
  assert.equal(enforceReplyQuality("Bonjour, je suis Youssef, votre commercial. Je peux vous aider ?", { alreadyIntroduced: true }), "Je peux vous aider ?")
  assert.equal(countSentences("Quels sont vos horaires ?"), 1)
  assert.ok(enforceReplyQuality("a\n\n\n\nb") === "a\n\nb")
})

test("Contexte long : le salut reste reconnu après 30 messages", () => {
  const history = [{ role: "assistant", content: "Bonjour, je suis Youssef." }, ...Array.from({ length: 29 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `message ${i}` }))]
  assert.equal(history.length, 30)
  assert.equal(alreadyGreeted(history), true)
})

test("Normalisation et comparaison : « 9 h » et « 9h » sont la même information, le caractère nul est retiré", () => {
  assert.equal(sameValue("9 h – 18 h", "9h-18h"), true)
  assert.equal(sameValue("Tunis", "Sousse"), false)
  assert.equal(normalizeText("  a\u0000  b  "), "a b")
})
