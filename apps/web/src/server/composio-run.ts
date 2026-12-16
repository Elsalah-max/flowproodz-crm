// Intégrations OAuth clients via Composio v3 — fichier SERVEUR uniquement (jamais importé par un écran).
// SÉCURITÉ : seules les plateformes de COMPOSIO_TOOLKIT_IDS ayant leur COMPOSIO_AUTH_CONFIG_<TOOLKIT> défini sur le serveur
// sont acceptées. Toute autre application Composio est refusée.

import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationComposio } from "@/db/schema"
import { COMPOSIO_CATALOG, isAllowedComposioToolkit, resolveEnabledComposioToolkits } from "@/lib/composio-allowlist"
import type { ComposioToolkit } from "@/lib/composio-allowlist"
import { hmacHex, safeEqual } from "./crypto"

export class ComposioError extends Error {}

const composioBase = () => (process.env.COMPOSIO_API_BASE_URL ?? "https://backend.composio.dev/api/v3").replace(/\/+$/, "")
const signSecret = () => process.env.BETTER_AUTH_SECRET ?? ""
const STATE_TTL_MS = 30 * 60_000

function apiKey(): string {
  const k = (process.env.COMPOSIO_API_KEY ?? "").trim()
  if (!k) throw new ComposioError("Composio n'est pas encore configuré sur le serveur (COMPOSIO_API_KEY manquante).")
  return k
}

export function signComposioState(orgId: string, toolkit: ComposioToolkit): string {
  const body = `${orgId}.${toolkit}.${Date.now() + STATE_TTL_MS}`
  return `${body}.${hmacHex(signSecret(), `composio:${body}`)}`
}

export function verifyComposioState(state: string | null): { orgId: string; toolkit: ComposioToolkit } | null {
  if (!state) return null
  const i = state.lastIndexOf(".")
  if (i <= 0) return null
  const body = state.slice(0, i)
  if (!safeEqual(state.slice(i + 1), hmacHex(signSecret(), `composio:${body}`))) return null
  const [orgId, tk, exp] = body.split(".")
  if (!orgId || !tk || !isAllowedComposioToolkit(tk) || Number(exp) < Date.now()) return null
  return { orgId, toolkit: tk }
}

async function composioFetch<T = Record<string, unknown>>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${composioBase()}${path}`, {
    ...init,
    redirect: "error",
    headers: {
      "x-api-key": apiKey(),
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: init.signal ?? AbortSignal.timeout(20_000),
  })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    json = {}
  }
  if (!res.ok) {
    const msg = (json.error as { message?: string } | undefined)?.message ?? (typeof json.message === "string" ? json.message : `HTTP ${res.status}`)
    throw new ComposioError(`Composio a refusé la requête : ${msg}`)
  }
  return json as T
}

type EnabledToolkit = { id: ComposioToolkit; authConfigId: string; label: string }
let managedToolkitsPromise: Promise<EnabledToolkit[]> | null = null

/**
 * Utilise d'abord les auth-configs explicitement renseignées par Flowproodz.
 * Sinon, récupère les auth-configs Composio gérées par le projet : cela évite
 * de demander à l'administrateur de recopier manuellement six identifiants ac_.
 */
async function enabledComposioToolkits(): Promise<EnabledToolkit[]> {
  const explicit = resolveEnabledComposioToolkits(process.env)
  if (explicit.length) return explicit
  if (!(process.env.COMPOSIO_API_KEY ?? "").trim()) return []
  if (!managedToolkitsPromise) {
    managedToolkitsPromise = (async () => {
      const filter = (process.env.COMPOSIO_ENABLED_TOOLKITS ?? "")
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .filter(isAllowedComposioToolkit)
      // Google Analytics is kept in the allowlist for explicit server configuration,
      // but its legacy slug is not available in the current Composio project API.
      // Do not auto-create it on every boot; otherwise it produces a noisy error and
      // can make the integrations page look unhealthy even when Google connectors work.
      const desired = (filter.length
        ? filter
        : [
            "gmail",
            "outlook",
            "googlecalendar",
            "googledocs",
            "googledrive",
            "googlesheets",
            "googlebusinessprofile",
            "googleanalytics",
            "googlesearchconsole",
            "googletagmanager",
            "googleads",
            "metaads",
            "facebook",
            "instagram",
            "linkedin",
          ]) as ComposioToolkit[]
      const query = new URLSearchParams({ is_composio_managed: "true", toolkit_slug: desired.join(","), show_disabled: "false", limit: "200" })
      const response = await composioFetch<{ items?: unknown[] }>(`/auth_configs?${query.toString()}`)
      const found = new Map<ComposioToolkit, string>()
      for (const raw of response.items ?? []) {
        if (!raw || typeof raw !== "object") continue
        const item = raw as { id?: unknown; status?: unknown; toolkit?: { slug?: unknown } }
        const id = typeof item.id === "string" ? item.id.trim() : ""
        const slug = typeof item.toolkit?.slug === "string" ? item.toolkit.slug.toLowerCase() : ""
        if (id && isAllowedComposioToolkit(slug) && String(item.status ?? "ENABLED").toUpperCase() !== "DISABLED" && !found.has(slug)) found.set(slug, id)
      }
      for (const slug of desired) {
        if (found.has(slug)) continue
        try {
          const created = await composioFetch<{ auth_config?: { id?: string } }>("/auth_configs", { method: "POST", body: JSON.stringify({ toolkit: { slug } }) })
          const id = created.auth_config?.id?.trim()
          if (id) found.set(slug, id)
        } catch (error) {
          console.error(`[composio] création auth config ${slug}`, error)
        }
      }
      return desired.flatMap((id) => {
        const authConfigId = found.get(id)
        return authConfigId ? [{ id, authConfigId, label: COMPOSIO_CATALOG[id].label }] : []
      })
    })()
  }
  return managedToolkitsPromise
}

export async function composioStatusOf(orgId: string) {
  const enabled = await enabledComposioToolkits()
  // With no Composio credentials/toolkits enabled, the integrations page must
  // remain usable even when an older database has not received migration 057.
  // Once a toolkit is enabled, a missing table is surfaced by the page's
  // resilient status wrapper so it can be fixed through the migration runner.
  if (!enabled.length) return { enabled: false, toolkits: [] as { id: ComposioToolkit; label: string; descriptionFr: string; descriptionEn: string; connected: boolean; status: string | null; accountLabel: string | null }[] }
  const allowedIds = new Set(enabled.map((x) => x.id))
  const rows = await db.select().from(integrationComposio).where(eq(integrationComposio.organizationId, orgId))
  const connections: Partial<Record<ComposioToolkit, { status: string; accountLabel: string | null; updatedAt: Date }>> = {}
  for (const r of rows) {
    if (isAllowedComposioToolkit(r.toolkit) && allowedIds.has(r.toolkit)) {
      connections[r.toolkit] = { status: r.status, accountLabel: r.accountLabel, updatedAt: r.updatedAt }
    }
  }
  return {
    enabled: enabled.length > 0,
    toolkits: enabled.map((t) => ({
      id: t.id,
      label: t.label,
      descriptionFr: COMPOSIO_CATALOG[t.id].descriptionFr,
      descriptionEn: COMPOSIO_CATALOG[t.id].descriptionEn,
      connected: connections[t.id]?.status === "active",
      status: connections[t.id]?.status ?? null,
      accountLabel: connections[t.id]?.accountLabel ?? null,
    })),
  }
}

/** Crée une session de connexion OAuth hébergée chez Composio UNIQUEMENT pour une plateforme de la liste blanche activée. */
export async function createComposioConnectLink(orgId: string, toolkitRaw: string, baseOrigin: string): Promise<string> {
  if (!isAllowedComposioToolkit(toolkitRaw)) {
    throw new ComposioError("Cette plateforme n'est pas autorisée dans Flowproodz.")
  }
  const enabled = await enabledComposioToolkits()
  const found = enabled.find((t) => t.id === toolkitRaw)
  if (!found) {
    throw new ComposioError(`La connexion ${COMPOSIO_CATALOG[toolkitRaw].label} via Composio n'est pas activée sur ce serveur.`)
  }
  const origin = baseOrigin.replace(/\/+$/, "")
  const callbackUrl = `${origin}/api/integrations/composio/callback?state=${encodeURIComponent(signComposioState(orgId, found.id))}`
  const res = await composioFetch<{ redirect_url?: string; connected_account_id?: string }>("/connected_accounts/link", {
    method: "POST",
    body: JSON.stringify({
      auth_config_id: found.authConfigId,
      user_id: orgId,
      callback_url: callbackUrl,
    }),
  })
  if (!res.redirect_url || !res.connected_account_id) {
    throw new ComposioError("Composio n'a pas renvoyé de lien d'authentification.")
  }
  const set = {
    authConfigId: found.authConfigId,
    connectedAccountId: res.connected_account_id,
    status: "pending",
    updatedAt: new Date(),
  }
  await db
    .insert(integrationComposio)
    .values({ organizationId: orgId, toolkit: found.id, ...set })
    .onConflictDoUpdate({ target: [integrationComposio.organizationId, integrationComposio.toolkit], set })
  return res.redirect_url
}

/** Au retour OAuth du client, vérifie auprès de l'API Composio que le compte est réellement ACTIVE avant de le marquer connecté. */
export async function confirmComposioCallback(stateParam: string | null, connectedAccountIdParam?: string | null): Promise<"connected" | "pending" | "error"> {
  const verified = verifyComposioState(stateParam)
  if (!verified) return "error"
  const [row] = await db
    .select()
    .from(integrationComposio)
    .where(and(eq(integrationComposio.organizationId, verified.orgId), eq(integrationComposio.toolkit, verified.toolkit)))
    .limit(1)
  const accountId = row?.connectedAccountId || (connectedAccountIdParam ?? "").trim()
  if (!accountId) return "error"

  const info = await composioFetch<{ id?: string; status?: string; alias?: string; user_id?: string }>(`/connected_accounts/${encodeURIComponent(accountId)}`)
  if (info.user_id && info.user_id !== verified.orgId) return "error"
  const st = String(info.status ?? "").toUpperCase()
  const isActive = st === "ACTIVE" || st === "CONNECTED"
  const nextStatus = isActive ? "active" : "pending"
  await db
    .update(integrationComposio)
    .set({
      connectedAccountId: info.id || accountId,
      status: nextStatus,
      accountLabel: info.alias ?? row?.accountLabel ?? COMPOSIO_CATALOG[verified.toolkit].label,
      updatedAt: new Date(),
    })
    .where(and(eq(integrationComposio.organizationId, verified.orgId), eq(integrationComposio.toolkit, verified.toolkit)))
  return isActive ? "connected" : "pending"
}

export async function disconnectComposioOf(orgId: string, toolkitRaw: string) {
  if (!isAllowedComposioToolkit(toolkitRaw)) throw new ComposioError("Plateforme non autorisée.")
  const [row] = await db
    .select()
    .from(integrationComposio)
    .where(and(eq(integrationComposio.organizationId, orgId), eq(integrationComposio.toolkit, toolkitRaw)))
    .limit(1)
  if (!row) return
  if (row.connectedAccountId && (process.env.COMPOSIO_API_KEY ?? "").trim()) {
    await composioFetch(`/connected_accounts/${encodeURIComponent(row.connectedAccountId)}`, { method: "DELETE" }).catch(() => {})
  }
  await db.delete(integrationComposio).where(and(eq(integrationComposio.organizationId, orgId), eq(integrationComposio.toolkit, toolkitRaw)))
}
