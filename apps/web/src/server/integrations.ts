import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { apiRequestLog, contact, integrationConversions, integrationGoogleAnalytics, integrationKonnect, integrationPayment, integrationMeta, integrationApiKey, integrationLeadForm, integrationCalendar, integrationEmail, integrationWebhook, integrationWebhookDelivery } from "@/db/schema"
import { googleEnabled } from "./auth"
import { encryptSecret, randomToken, sha256 } from "./crypto"
import { revokeGmail } from "./gmail-oauth"
import { discoverChosen, listChoices, metaEnabled, removeConnection, saveConnection, verifyPageChoice } from "./meta-oauth"
import { publicBaseUrl, sendOrgMail } from "./mailer"
import { syncMetaLeads } from "./meta-leads"
import { authed, notDemo, ownerNotDemo } from "./session"
import { META_KINDS, WEBHOOK_EVENTS, idInput, newId } from "./util"
import type { MetaKind } from "./util"
import { auditS } from "./audit"
import { composioStatusOf } from "./composio-run"
import { kapsoStatusOf } from "./kapso-messaging"
import { assertPublicUrl, deliverToWebhook, emitEvent } from "./webhooks"
import { phone8Of } from "./contact-match-core"
import { integrationStatusMessage } from "@/lib/integration-status"

function integrationStatusError(service: "Composio" | "Kapso", error: unknown): string {
  console.error(`[integrations] ${service} status indisponible`, error instanceof Error ? error.message : error)
  return integrationStatusMessage(service, error)
}

// ---------- Lecture ----------
export const getIntegrations = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const [email] = await db.select().from(integrationEmail).where(eq(integrationEmail.organizationId, orgId)).limit(1)
    const [cal] = await db.select().from(integrationCalendar).where(eq(integrationCalendar.organizationId, orgId)).limit(1)
    const [lead] = await db.select().from(integrationLeadForm).where(eq(integrationLeadForm.organizationId, orgId)).limit(1)
    const hooks = await db.select().from(integrationWebhook).where(eq(integrationWebhook.organizationId, orgId)).orderBy(desc(integrationWebhook.createdAt))
    const deliveries = await db
      .select()
      .from(integrationWebhookDelivery)
      .where(eq(integrationWebhookDelivery.organizationId, orgId))
      .orderBy(desc(integrationWebhookDelivery.createdAt))
      .limit(15)
    const keys = await db
      .select({ id: integrationApiKey.id, name: integrationApiKey.name, prefix: integrationApiKey.prefix, scopes: integrationApiKey.scopes, lastUsedAt: integrationApiKey.lastUsedAt, createdAt: integrationApiKey.createdAt })
      .from(integrationApiKey)
      .where(eq(integrationApiKey.organizationId, orgId))
      .orderBy(desc(integrationApiKey.createdAt))
    const apiLog = await db
      .select({ id: apiRequestLog.id, keyName: apiRequestLog.keyName, method: apiRequestLog.method, path: apiRequestLog.path, status: apiRequestLog.status, createdAt: apiRequestLog.createdAt })
      .from(apiRequestLog)
      .where(eq(apiRequestLog.organizationId, orgId))
      .orderBy(desc(apiRequestLog.createdAt))
      .limit(20)
    const owner = context.session.role === "owner"
    const platformAdmin = !!context.session.platformAdmin
    const [kapso, composio] = await Promise.all([
      kapsoStatusOf(orgId)
        .then((value) => ({ ...value, error: undefined as string | undefined }))
        .catch((error) => ({ enabled: false, status: null as "pending" | "connected" | null, phoneNumber: null, phoneNumberId: null, error: integrationStatusError("Kapso", error) })),
      composioStatusOf(orgId)
        .then((value) => ({ ...value, error: undefined as string | undefined }))
        .catch((error) => ({ enabled: false, toolkits: [], error: integrationStatusError("Composio", error) })),
    ])
    const integrationErrors = [kapso.error, composio.error].filter((x): x is string => !!x)
    const metaRows = await db.select({ kind: integrationMeta.kind, accountName: integrationMeta.accountName, detail: integrationMeta.detail }).from(integrationMeta).where(eq(integrationMeta.organizationId, orgId))
    const connections: Partial<Record<MetaKind, { name: string; detail: string | null }>> = {}
    for (const r of metaRows) if ((META_KINDS as readonly string[]).includes(r.kind)) connections[r.kind as MetaKind] = { name: r.accountName, detail: r.detail }
    return {
      meta: { enabled: metaEnabled(), connections },
      kapso,
      composio,
      integrationErrors,
      platformAdmin,
      owner,
      plan: context.session.plan,
      mcpUrl: `${publicBaseUrl()}/api/mcp`,
      events: [...WEBHOOK_EVENTS] as string[],
      email: email
        ? { host: email.host, port: email.port, secure: email.secure, username: email.username ?? "", hasPassword: !!email.passwordEnc, fromName: email.fromName ?? "", fromEmail: email.fromEmail, provider: email.provider, oauthEmail: email.oauthEmail ?? "" }
        : null,
      calendarToken: cal?.token ?? null,
      leadToken: lead?.token ?? null,
      konnect: (await db.select({ id: integrationKonnect.organizationId }).from(integrationKonnect).where(eq(integrationKonnect.organizationId, orgId)).limit(1)).length > 0,
      gaConnected: (await db.select({ id: integrationGoogleAnalytics.organizationId }).from(integrationGoogleAnalytics).where(eq(integrationGoogleAnalytics.organizationId, orgId)).limit(1)).length > 0,
      payGateways: (await db.select({ provider: integrationPayment.provider }).from(integrationPayment).where(eq(integrationPayment.organizationId, orgId))).map((r) => r.provider),
      conversionsOn: await db
        .select({ d: integrationConversions.metaDatasetId, g: integrationConversions.googleFeedToken })
        .from(integrationConversions)
        .where(eq(integrationConversions.organizationId, orgId))
        .then((r) => !!(r[0]?.d || r[0]?.g)),
      googleLogin: googleEnabled(),
      webhooks: hooks.map((h) => ({ id: h.id, url: h.url, events: h.events.split(",").filter(Boolean), active: h.active, secret: owner ? h.secret : null, createdAt: h.createdAt })),
      deliveries: deliveries.map((d) => ({ id: d.id, webhookId: d.webhookId, event: d.event, statusCode: d.statusCode, ok: d.ok, error: d.error, createdAt: d.createdAt })),
      apiKeys: keys,
      apiLog,
    }
  })

// ---------- E-mail (SMTP) ----------
const emailInput = z.object({
  host: z.string().trim().min(1, "Serveur requis").max(200),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z.string().trim().max(200).optional().default(""),
  password: z.string().max(500).optional().default(""),
  fromName: z.string().trim().max(100).optional().default(""),
  fromEmail: z.string().trim().email("Adresse d'expéditeur invalide"),
})

export const saveEmailSettings = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(emailInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [prev] = await db.select({ p: integrationEmail.passwordEnc }).from(integrationEmail).where(eq(integrationEmail.organizationId, orgId)).limit(1)
    const values = {
      host: data.host,
      port: data.port,
      secure: data.secure,
      username: data.username || null,
      // Mot de passe vide = on garde l'ancien.
      passwordEnc: data.password ? encryptSecret(data.password) : (prev?.p ?? null),
      fromName: data.fromName || null,
      fromEmail: data.fromEmail,
      // Un réglage SMTP remplace une éventuelle connexion Gmail.
      provider: "smtp",
      oauthRefreshEnc: null,
      oauthEmail: null,
      updatedAt: new Date(),
    }
    await db.insert(integrationEmail).values({ organizationId: orgId, ...values }).onConflictDoUpdate({ target: integrationEmail.organizationId, set: values })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.email_saved", "Envoi d'e-mails configuré")
    return { ok: true }
  })

export const removeEmailSettings = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await revokeGmail(context.session.organizationId)
    await db.delete(integrationEmail).where(eq(integrationEmail.organizationId, context.session.organizationId))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.email_removed", "Envoi d'e-mails déconnecté")
    return { ok: true }
  })

export const sendTestEmail = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ to: z.string().trim().email("Adresse invalide") }))
  .handler(async ({ data, context }) => {
    await sendOrgMail(context.session.organizationId, {
      to: data.to,
      subject: "Flowproodz — e-mail de test / test email",
      text: "Votre connexion e-mail fonctionne.\nYour email connection works.",
    })
    return { ok: true }
  })

// ---------- Calendrier (ICS) ----------
export const enableCalendar = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    const orgId = context.session.organizationId
    const token = randomToken(24)
    await db.insert(integrationCalendar).values({ organizationId: orgId, token }).onConflictDoUpdate({ target: integrationCalendar.organizationId, set: { token } })
    return { token }
  })

export const disableCalendar = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await db.delete(integrationCalendar).where(eq(integrationCalendar.organizationId, context.session.organizationId))
    return { ok: true }
  })

// ---------- Webhooks ----------
const eventsSchema = z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Choisissez au moins un événement")

export const createWebhook = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ url: z.string().trim().min(1, "Adresse requise").max(500), events: eventsSchema }))
  .handler(async ({ data, context }) => {
    await assertPublicUrl(data.url)
    const id = newId()
    await db.insert(integrationWebhook).values({ id, organizationId: context.session.organizationId, url: data.url, secret: `whsec_${randomToken(20)}`, events: data.events.join(",") })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.webhook_created", "Webhook créé")
    return { id }
  })

export const toggleWebhook = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ id: z.string().min(1), active: z.boolean() }))
  .handler(async ({ data, context }) => {
    await db.update(integrationWebhook).set({ active: data.active }).where(and(eq(integrationWebhook.id, data.id), eq(integrationWebhook.organizationId, context.session.organizationId)))
    return { ok: true }
  })

export const deleteWebhook = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    await db.delete(integrationWebhook).where(and(eq(integrationWebhook.id, data.id), eq(integrationWebhook.organizationId, context.session.organizationId)))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.webhook_deleted", "Webhook supprimé")
    return { ok: true }
  })

export const testWebhook = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const [hook] = await db.select().from(integrationWebhook).where(and(eq(integrationWebhook.id, data.id), eq(integrationWebhook.organizationId, orgId))).limit(1)
    if (!hook) throw new Error("Webhook introuvable")
    const res = await deliverToWebhook(hook, "test.ping", { message: "Flowproodz test" })
    if (!res.ok) throw new Error(`Échec de l'envoi : ${res.error ?? "erreur"}`)
    return res
  })

// ---------- Clés d'API ----------
export const createApiKey = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ name: z.string().trim().min(1, "Nom requis").max(60), access: z.enum(["read", "write"]).default("write") }))
  .handler(async ({ data, context }) => {
    const key = `fp_${randomToken(24)}`
    await db.insert(integrationApiKey).values({ id: newId(), organizationId: context.session.organizationId, name: data.name, keyHash: sha256(key), prefix: key.slice(0, 7), scopes: data.access === "read" ? "read" : "read,write" })
    // La clé n'est affichée qu'une seule fois.
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.api_key_created", "Clé d'API créée")
    return { key }
  })

export const deleteApiKey = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    await db.delete(integrationApiKey).where(and(eq(integrationApiKey.id, data.id), eq(integrationApiKey.organizationId, context.session.organizationId)))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.api_key_deleted", "Clé d'API supprimée")
    return { ok: true }
  })

// ---------- Agent IA (Oryxos) ----------
/** Pack IA : crée en un clic la clé de l'agent et, si l'adresse est donnée, l'alerte « message reçu » vers l'agent. */
export const connectAgent = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ name: z.string().trim().min(1).max(60).default("Agent Oryxos"), webhookUrl: z.string().trim().max(500).optional() }))
  .handler(async ({ data, context }) => {
    if (context.session.plan !== "ia") throw new Error("L'agent IA est réservé au pack IA. Contactez Flowproodz pour changer de pack.")
    const orgId = context.session.organizationId
    let webhookSecret: string | null = null
    if (data.webhookUrl) {
      await assertPublicUrl(data.webhookUrl)
      webhookSecret = `whsec_${randomToken(20)}`
      await db.insert(integrationWebhook).values({ id: newId(), organizationId: orgId, url: data.webhookUrl, secret: webhookSecret, events: ["message.received", "contact.created"].join(",") })
    }
    const key = `fp_${randomToken(24)}`
    await db.insert(integrationApiKey).values({ id: newId(), organizationId: orgId, name: data.name, keyHash: sha256(key), prefix: key.slice(0, 7), scopes: "read,write" })
    // La clé n'est affichée qu'une seule fois.
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.agent_connected", "Agent Oryxos branché")
    return { key, mcpUrl: `${publicBaseUrl()}/api/mcp`, webhookSecret }
  })

// ---------- Prospects des publicités Facebook / Instagram ----------
export const importMetaLeads = createServerFn({ method: "POST" })
  .middleware([notDemo])
  .handler(async ({ context }) => {
    try {
      return await syncMetaLeads(context.session.organizationId)
    } catch (e) {
      throw new Error(`Import impossible : ${e instanceof Error ? e.message.slice(0, 200) : "erreur"}`)
    }
  })

// ---------- Import CSV de contacts ----------
function parseCsv(text: string) {
  const first = text.split(/\r?\n/, 1)[0] ?? ""
  const delim = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ","
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  const src = text.replace(/^\uFEFF/, "")
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delim) {
      row.push(cell)
      cell = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++
      row.push(cell)
      cell = ""
      if (row.some((c) => c.trim())) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim())) rows.push(row)
  return rows
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "")
const COLS: Record<string, string[]> = {
  firstName: ["prenom", "firstname", "first", "givenname"],
  lastName: ["nom", "lastname", "last", "surname", "familyname", "nomdefamille"],
  email: ["email", "mail", "courriel", "emailaddress"],
  phone: ["telephone", "tel", "phone", "mobile", "gsm"],
}

export const importContactsCsv = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ csv: z.string().min(1).max(2_000_000) }))
  .handler(async ({ data, context }) => {
    const orgId = context.session.organizationId
    const rows = parseCsv(data.csv)
    if (rows.length < 2) throw new Error("Le fichier doit contenir une ligne d'en-têtes et au moins un contact")
    const header = rows[0]!.map(norm)
    const idx = (k: string) => header.findIndex((h) => COLS[k]!.includes(h))
    const iFirst = idx("firstName")
    const iLast = idx("lastName")
    const iEmail = idx("email")
    const iPhone = idx("phone")
    if (iFirst < 0 && iLast < 0 && iEmail < 0) throw new Error("Colonnes non reconnues. Utilisez : prénom, nom, email, téléphone")
    if (rows.length - 1 > 2000) throw new Error("2000 contacts maximum par import")

    const known = await db.select({ e: contact.email, p: contact.phone }).from(contact).where(eq(contact.organizationId, orgId))
    const existing = new Set(known.map((r) => r.e?.toLowerCase()).filter(Boolean) as string[])
    // Sans e-mail, le contact est reconnu par son numéro (8 derniers chiffres, même règle que WhatsApp) : réimporter le même fichier ne crée pas de doublon.
    const existingPhones = new Set(known.map((r) => phone8Of(r.p)).filter(Boolean) as string[])
    const toInsert: (typeof contact.$inferInsert)[] = []
    let skipped = 0
    for (const r of rows.slice(1)) {
      const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "")
      const email = get(iEmail).toLowerCase()
      let firstName = get(iFirst)
      const lastName = get(iLast)
      if (!firstName && !lastName) firstName = email.split("@")[0] ?? ""
      const emailOk = !email || z.string().email().safeParse(email).success
      const phone8 = phone8Of(get(iPhone))
      if (!firstName || !emailOk || (email && existing.has(email)) || (!email && phone8 && existingPhones.has(phone8))) {
        skipped++
        continue
      }
      if (email) existing.add(email)
      if (phone8) existingPhones.add(phone8)
      toInsert.push({ id: newId(), organizationId: orgId, firstName: firstName.slice(0, 100), lastName: lastName.slice(0, 100), email: email || null, phone: get(iPhone).slice(0, 40) || null, status: "prospect", origin: "import" })
    }
    for (let i = 0; i < toInsert.length; i += 500) await db.insert(contact).values(toInsert.slice(i, i + 500))
    for (const c of toInsert.slice(0, 20)) emitEvent(orgId, "contact.created", { id: c.id, firstName: c.firstName, lastName: c.lastName, email: c.email })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "data.import", "Import de contacts (fichier)")
    return { imported: toInsert.length, skipped }
  })

// ---------- Formulaire de capture de leads (site web) ----------
export const enableLeadForm = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    const token = randomToken(16)
    await db
      .insert(integrationLeadForm)
      .values({ organizationId: context.session.organizationId, token })
      .onConflictDoUpdate({ target: integrationLeadForm.organizationId, set: { token } })
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.lead_form_on", "Réception des prospects activée (nouvelle clé)")
    return { token }
  })

export const disableLeadForm = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .handler(async ({ context }) => {
    await db.delete(integrationLeadForm).where(eq(integrationLeadForm.organizationId, context.session.organizationId))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.lead_form_off", "Réception des prospects désactivée")
    return { ok: true }
  })

// ---------- Meta (Facebook, Instagram, WhatsApp, Ads) ----------
const choiceInput = z.object({ choice: z.string().min(1).max(4000) })

/** Écran de choix : relit l'état signé reçu du retour Facebook et liste les Pages / numéros / comptes publicitaires de ce compte. */
export const getMetaChoices = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(choiceInput)
  .handler(async ({ data, context }) => {
    const state = verifyPageChoice(data.choice)
    if (!state || state.orgId !== context.session.organizationId || state.userId !== context.session.userId) throw new Error("Ce lien a expiré. Recommencez la connexion.")
    const options = await listChoices(state.kind, state.userToken)
    return { kind: state.kind, options }
  })

/** Relie la Page, le numéro ou le compte publicitaire choisi par l'utilisateur sur l'écran de sélection. */
export const confirmMetaChoice = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(choiceInput.extend({ id: z.string().min(1).max(100) }))
  .handler(async ({ data, context }) => {
    const state = verifyPageChoice(data.choice)
    if (!state || state.orgId !== context.session.organizationId || state.userId !== context.session.userId) throw new Error("Ce lien a expiré. Recommencez la connexion.")
    const found = await discoverChosen(state.kind, state.userToken, data.id)
    if (!found) throw new Error("Introuvable. Recommencez la connexion.")
    await saveConnection(context.session.organizationId, state.kind, found)
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.meta_connected", `${state.kind} connecté (${found.accountName})`)
    return { ok: true, kind: state.kind, name: found.accountName }
  })

export const disconnectMeta = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(z.object({ kind: z.enum(META_KINDS) }))
  .handler(async ({ data, context }) => {
    await removeConnection(context.session.organizationId, data.kind)
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "integrations.meta_disconnected", `${data.kind} déconnecté`)
    return { ok: true }
  })

