import { db } from "@/db"
import { agentConfigChange, agentConfigField } from "@/db/schema"
import { configFields, isPrivateKey } from "@/lib/agent-config-fields"
import { deriveStatuses, normalizeText, readFieldValue, sameValue } from "@/lib/agent-config-core"
import type { ConfigSnapshot, ConfigSource, FieldStatus, StatusMap } from "@/lib/agent-config-core"
import { newId } from "./util"

// HISTORIQUE ET STATUTS : module neutre (aucun import de agent.ts ni de agent-config.ts) pour pouvoir être utilisé
// partout où la configuration structurée est écrite : formulaire, import de site web, conversation, activation.
// La configuration elle-même reste unique (agent_profile) ; on ne stocke ici que la provenance et les changements.

export type ConfigDiff = { key: string; oldValue: string; newValue: string }

/** Champs dont la valeur a réellement changé entre deux versions de la configuration. */
export function diffConfig(before: ConfigSnapshot, after: ConfigSnapshot): ConfigDiff[] {
  const out: ConfigDiff[] = []
  for (const f of configFields(after.sector)) {
    const a = readFieldValue(before, f)
    const b = readFieldValue(after, f)
    if (sameValue(a, b)) continue
    out.push({ key: f.key, oldValue: a, newValue: b })
  }
  return out
}

/** Écrit les lignes d'historique (ancienne valeur, nouvelle valeur, source, auteur, confirmation du client). */
export async function recordChanges(orgId: string, changes: ConfigDiff[], source: ConfigSource, author: { id: string; name: string }, confirmed: boolean) {
  if (!changes.length) return
  await db.insert(agentConfigChange).values(
    changes.map((c) => ({
      id: newId(),
      organizationId: orgId,
      fieldKey: c.key,
      oldValue: normalizeText(c.oldValue, 3000),
      newValue: normalizeText(c.newValue, 3000),
      source,
      authorId: author.id,
      authorName: (author.name || "").slice(0, 120),
      confirmed,
    })),
  )
}

/** Enregistre le statut d'un champ (provenance + confirmation). */
export async function recordStatuses(orgId: string, statuses: StatusMap, keys: string[], userId: string) {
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

/**
 * Trace un enregistrement venu du formulaire (ou d'un import de site) : mêmes statuts et même historique que la
 * conversation, donc le client voit toujours d'où vient chaque valeur. Une valeur vidée repasse « incomplet ».
 */
export async function recordFormSave(input: {
  organizationId: string
  userId: string
  authorName: string
  before: ConfigSnapshot
  after: ConfigSnapshot
  source: ConfigSource
  /** Une saisie faite par le client dans le formulaire vaut confirmation ; un import de site reste à vérifier. */
  confirmed: boolean
}) {
  const changes = diffConfig(input.before, input.after)
  if (!changes.length) return { changed: 0 }
  await recordChanges(input.organizationId, changes, input.source, { id: input.userId, name: input.authorName }, input.confirmed)
  const statuses: StatusMap = { ...deriveStatuses(input.after, {}) }
  const stamp = new Date().toISOString()
  const status: FieldStatus = input.confirmed ? "confirme" : "propose"
  for (const c of changes) {
    if (isPrivateKey(c.key) && c.newValue.trim()) {
      statuses[c.key] = { status: "interdit", source: input.source, updatedAt: stamp, confirmedAt: input.confirmed ? stamp : null }
      continue
    }
    statuses[c.key] = c.newValue.trim()
      ? { status, source: input.source, updatedAt: stamp, confirmedAt: input.confirmed ? stamp : null }
      : { status: "incomplet", source: input.source, updatedAt: stamp, confirmedAt: null }
  }
  await recordStatuses(
    input.organizationId,
    statuses,
    changes.map((c) => c.key),
    input.userId,
  )
  return { changed: changes.length }
}
