import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { and, desc, eq, notInArray } from "drizzle-orm"
import { db } from "@/db"
import { integrationWebhook, integrationWebhookDelivery } from "@/db/schema"
import { hmacHex } from "./crypto"

import { newId } from "./util"
import type { WEBHOOK_EVENTS } from "./util"

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

function isPrivateAddress(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number]
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  const v = ip.toLowerCase()
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.")
}

/** Refuse les adresses internes (SSRF) : un webhook ne doit viser qu'un service public. */
export async function assertPublicUrl(raw: string) {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error("Adresse invalide")
  }
  const allowPrivate = process.env.ALLOW_PRIVATE_WEBHOOKS === "true"
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) throw new Error("L'adresse doit commencer par https://")
  if (url.username || url.password) throw new Error("Adresse invalide")
  if (!allowPrivate) {
    const addresses = isIP(url.hostname) ? [{ address: url.hostname }] : await lookup(url.hostname, { all: true }).catch(() => [])
    if (addresses.length === 0) throw new Error("Adresse introuvable")
    if (addresses.some((a) => isPrivateAddress(a.address))) throw new Error("Cette adresse pointe vers un réseau interne : elle est refusée")
  }
  return url
}

async function deliver(hook: { id: string; organizationId: string; url: string; secret: string }, event: string, payload: unknown) {
  const body = JSON.stringify({ event, createdAt: new Date().toISOString(), data: payload })
  const timestamp = String(Math.floor(Date.now() / 1000))
  let statusCode: number | null = null
  let error: string | null = null
  try {
    const url = await assertPublicUrl(hook.url)
    const res = await fetch(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Flowproodz-Webhook/1.0",
        "X-Flowproodz-Event": event,
        "X-Flowproodz-Timestamp": timestamp,
        "X-Flowproodz-Signature": `sha256=${hmacHex(hook.secret, `${timestamp}.${body}`)}`,
      },
      body,
    })
    statusCode = res.status
    if (!res.ok) error = `HTTP ${res.status}`
  } catch (e) {
    error = e instanceof Error ? e.message.slice(0, 200) : "Erreur d'envoi"
  }
  await db.insert(integrationWebhookDelivery).values({
    id: newId(),
    webhookId: hook.id,
    organizationId: hook.organizationId,
    event,
    statusCode,
    ok: error === null,
    error,
  })
  // On ne garde que les 50 dernières livraisons de l'espace.
  const keep = await db
    .select({ id: integrationWebhookDelivery.id })
    .from(integrationWebhookDelivery)
    .where(eq(integrationWebhookDelivery.organizationId, hook.organizationId))
    .orderBy(desc(integrationWebhookDelivery.createdAt))
    .limit(50)
  if (keep.length === 50) {
    await db
      .delete(integrationWebhookDelivery)
      .where(and(eq(integrationWebhookDelivery.organizationId, hook.organizationId), notInArray(integrationWebhookDelivery.id, keep.map((k) => k.id))))
  }
  return { ok: error === null, statusCode, error }
}

export const deliverToWebhook = deliver

/** Notifie les webhooks de l'espace. Ne bloque jamais l'action de l'utilisateur et n'échoue jamais. */
export function emitEvent(organizationId: string, event: WebhookEvent, payload: unknown) {
  void (async () => {
    // Vente gagnée : renvoyée tout de suite à Meta si l'espace a activé les conversions (sinon rien).
    if (event === "deal.won")
      void import("./ad-conversions-run")
        .then(async (m) => {
          const s = await m.conversionSettings(organizationId)
          if (!s) return
          await m.snapshotConversions(organizationId)
          await m.sendMetaConversions(organizationId, s)
        })
        .catch(() => undefined)
    try {
      const hooks = await db
        .select()
        .from(integrationWebhook)
        .where(and(eq(integrationWebhook.organizationId, organizationId), eq(integrationWebhook.active, true)))
      await Promise.all(hooks.filter((h) => h.events.split(",").includes(event)).map((h) => deliver(h, event, payload)))
    } catch {
      /* les webhooks ne doivent jamais casser l'application */
    }
  })()
}
