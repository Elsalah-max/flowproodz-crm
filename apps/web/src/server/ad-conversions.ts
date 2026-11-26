// Conversions publicitaires : fonctions appelées par l'écran Intégrations (le travail serveur est dans ad-conversions-run.ts).
import { createServerFn } from "@tanstack/react-start"
import { eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { adConversion, integrationConversions } from "@/db/schema"
import { auditS } from "./audit"
import { encryptSecret, randomToken } from "./crypto"
import { sendMetaConversions, snapshotConversions } from "./ad-conversions-run"
import { authed, ownerNotDemo } from "./session"

// ---------- Réglages (Intégrations) ----------
export const getConversionSettings = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const [s] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    const [stats] = await db
      .select({
        total: sql<number>`count(*)::int`,
        metaSent: sql<number>`count(*) filter (where ${adConversion.metaSentAt} is not null and ${adConversion.metaError} is null)::int`,
        lastError: sql<string | null>`max(${adConversion.metaError})`,
      })
      .from(adConversion)
      .where(eq(adConversion.organizationId, orgId))
    return {
      owner: context.session.role === "owner" && !context.session.demo,
      meta: { connected: !!(s?.metaDatasetId && s.metaTokenEnc), datasetId: s?.metaDatasetId ?? "", testCode: s?.metaTestCode ?? "" },
      google: { feedToken: s?.googleFeedToken ?? null, wonName: s?.googleWonName ?? "Vente CRM", qualifiedName: s?.googleQualifiedName ?? "Prospect qualifié CRM" },
      stats: { total: stats?.total ?? 0, metaSent: stats?.metaSent ?? 0, lastError: stats?.lastError ?? null },
    }
  })

export const saveMetaConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(
    z.object({
      datasetId: z.string().trim().regex(/^\d{6,25}$/, "Identifiant du jeu de données invalide (des chiffres)"),
      token: z.string().trim().max(1000).default(""),
      testCode: z.string().trim().max(40).regex(/^[A-Za-z0-9_]*$/, "Code de test invalide").default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [cur] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    if (!data.token && !cur?.metaTokenEnc) throw new Error("Collez le jeton d'accès de l'API Conversions.")
    const set = { metaDatasetId: data.datasetId, metaTestCode: data.testCode || null, ...(data.token ? { metaTokenEnc: encryptSecret(data.token) } : {}) }
    await db.insert(integrationConversions).values({ organizationId: orgId, ...set }).onConflictDoUpdate({ target: integrationConversions.organizationId, set })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.conversions_meta", "Conversions Meta configurées")
    return { ok: true }
  })

export const disconnectMetaConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await db.update(integrationConversions).set({ metaDatasetId: null, metaTokenEnc: null, metaTestCode: null }).where(eq(integrationConversions.organizationId, context.session.organizationId))
    return { ok: true }
  })

export const enableGoogleConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ wonName: z.string().trim().min(1).max(100), qualifiedName: z.string().trim().min(1).max(100), regenerate: z.boolean().default(false) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [cur] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    const token = !cur?.googleFeedToken || data.regenerate ? randomToken(24) : cur.googleFeedToken
    const set = { googleFeedToken: token, googleWonName: data.wonName, googleQualifiedName: data.qualifiedName }
    await db.insert(integrationConversions).values({ organizationId: orgId, ...set }).onConflictDoUpdate({ target: integrationConversions.organizationId, set })
    return { ok: true }
  })

export const disableGoogleConversions = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await db.update(integrationConversions).set({ googleFeedToken: null }).where(eq(integrationConversions.organizationId, context.session.organizationId))
    return { ok: true }
  })

/** « Envoyer maintenant » : fige et envoie tout de suite (sans attendre la tâche du matin). */
export const sendConversionsNow = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const [s] = await db.select().from(integrationConversions).where(eq(integrationConversions.organizationId, orgId)).limit(1)
    const found = await snapshotConversions(orgId)
    const meta = s ? await sendMetaConversions(orgId, s) : { sent: 0, skipped: 0, error: null }
    return { found, ...meta }
  })
