import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { account, billingSettings, invoice, invoiceItem, invoicePayment, member, organization, session, signupInvite, subscriptionPayment, user } from "@/db/schema"
import { PAYMENT_METHODS, computeTotals, currencyDecimals, roundTo } from "@/lib/invoice-math"
import { PLANS, addMonths, daysBetween, subscriptionOf, todayTunis } from "@/lib/subscription"
import { auth } from "./auth"
import { ensureSettings } from "./billing-core"
import { inviteMail, platformMailEnabled, sendPlatformMail, subscriptionInvoiceMail } from "./platform-mail"
import { platformAdminOnly } from "./session"
import { CURRENCIES, DEFAULT_CURRENCY, newId, slugify } from "./util"

// Référence qualifiée : Drizzle n'ajoute pas le préfixe de table dans un SELECT sans jointure.
const ORG_ID = sql.raw('"organization"."id"')

export type ClientRow = {
  id: string
  name: string
  createdAt: Date
  currency: string
  paidUntil: string | null
  suspendedAt: Date | null
  graceDays: number
  reminderDays: number
  plan: string
  price: number | null
  billingMonths: number
  billingTaxId: string | null
  billingAddress: string | null
  ownerId: string | null
  ownerName: string | null
  ownerEmail: string | null
  users: number
  contacts: number
  deals: number
  lastLogin: Date | null
  /** Agent : appels autorisés par mois, appels et coût estimé (dollars) du mois en cours. */
  agentQuota: number
  agentCalls: number
  agentCostUsd: number
}

export type RevenueOverview = {
  currency: string
  taxRate: number
  stamp: number
  year: number
  month: number
  /** Revenu annuel prévu (hors taxes) des clients actifs, d'après leur prix. */
  annual: number
  withoutPrice: number
  plans: { essentiel: number; ia: number }
  states: { active: number; expiring: number; grace: number; suspended: number; unlimited: number }
  byMonth: { month: string; amount: number }[]
  upcoming: { id: string; name: string; paidUntil: string; price: number | null }[]
  suspended: { id: string; name: string; ownerEmail: string | null; paidUntil: string | null }[]
  payments: { id: string; orgName: string; amount: number; paidAt: string; months: number; invoiceId: string | null; invoiceNumber: string | null; emailedAt: Date | null }[]
}

/** Chiffres du vendeur : encaissements, revenu annuel prévu, packs, échéances proches, clients coupés. */
async function revenueOverview(adminOrgId: string, clients: ClientRow[]): Promise<RevenueOverview> {
  const today = todayTunis()
  const [admin] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, adminOrgId)).limit(1)
  const others = clients.filter((c) => c.id !== adminOrgId)
  const states = { active: 0, expiring: 0, grace: 0, suspended: 0, unlimited: 0 }
  const plans = { essentiel: 0, ia: 0 }
  let annual = 0
  let withoutPrice = 0
  const upcoming: RevenueOverview["upcoming"] = []
  const suspended: RevenueOverview["suspended"] = []
  for (const c of others) {
    const sub = subscriptionOf(c, today)
    states[sub.state]++
    if (sub.state === "suspended") {
      suspended.push({ id: c.id, name: c.name, ownerEmail: c.ownerEmail, paidUntil: c.paidUntil })
      continue
    }
    plans[c.plan === "ia" ? "ia" : "essentiel"]++
    if (sub.state === "unlimited") continue
    if (c.price === null) withoutPrice++
    else annual += (c.price * 12) / Math.max(1, c.billingMonths)
    if (c.paidUntil && daysBetween(today, c.paidUntil) <= 30) upcoming.push({ id: c.id, name: c.name, paidUntil: c.paidUntil, price: c.price })
  }
  upcoming.sort((a, b) => a.paidUntil.localeCompare(b.paidUntil))
  const yearStart = `${today.slice(0, 4)}-01-01`
  const monthStart = `${today.slice(0, 7)}-01`
  const from = addMonths(monthStart, -11)
  const notAdmin = sql`${subscriptionPayment.organizationId} <> ${adminOrgId}`
  const rows = await db
    .select({ month: sql<string>`to_char(${subscriptionPayment.paidAt}, 'YYYY-MM')`, amount: sql<string>`sum(${subscriptionPayment.amount})` })
    .from(subscriptionPayment)
    .where(and(sql`${subscriptionPayment.paidAt} >= ${from}`, notAdmin))
    .groupBy(sql`1`)
  const byKey = new Map(rows.map((r) => [r.month, Number(r.amount)]))
  const byMonth = Array.from({ length: 12 }, (_, i) => {
    const m = addMonths(from, i).slice(0, 7)
    return { month: m, amount: byKey.get(m) ?? 0 }
  })
  const [sums = { year: "0", month: "0" }] = await db
    .select({
      year: sql<string>`coalesce(sum(${subscriptionPayment.amount}) filter (where ${subscriptionPayment.paidAt} >= ${yearStart}), 0)`,
      month: sql<string>`coalesce(sum(${subscriptionPayment.amount}) filter (where ${subscriptionPayment.paidAt} >= ${monthStart}), 0)`,
    })
    .from(subscriptionPayment)
    .where(notAdmin)
  const payments = await db
    .select({
      id: subscriptionPayment.id,
      orgName: organization.name,
      amount: subscriptionPayment.amount,
      paidAt: subscriptionPayment.paidAt,
      months: subscriptionPayment.months,
      invoiceId: subscriptionPayment.invoiceId,
      invoiceNumber: subscriptionPayment.invoiceNumber,
      emailedAt: subscriptionPayment.emailedAt,
    })
    .from(subscriptionPayment)
    .innerJoin(organization, eq(organization.id, subscriptionPayment.organizationId))
    .orderBy(desc(subscriptionPayment.paidAt), desc(subscriptionPayment.createdAt))
    .limit(10)
  const cur = admin?.currency ?? "TND"
  const [bs] = await db.select({ taxRate: billingSettings.defaultTaxRate, stamp: billingSettings.stampAmount }).from(billingSettings).where(eq(billingSettings.organizationId, adminOrgId)).limit(1)
  return {
    currency: cur,
    taxRate: bs ? Number(bs.taxRate) : cur === "TND" ? 19 : 20,
    stamp: bs ? Number(bs.stamp) : cur === "TND" ? 1 : 0,
    year: Number(sums.year),
    month: Number(sums.month),
    annual: roundTo(annual, currencyDecimals(cur)),
    withoutPrice,
    plans,
    states,
    byMonth,
    upcoming,
    suspended,
    payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
  }
}

export const getAdminOverview = createServerFn({ method: "GET" })
  .middleware([platformAdminOnly])
  .handler(async ({ context }) => {
    // Les espaces de démonstration (effacés après 24 h) ne comptent pas comme des clients.
    const [totals = { organizations: 0, users: 0, week: 0, month: 0, demos: 0 }] = await db
      .select({
        organizations: sql<number>`(select count(*)::int from organization where not is_demo)`,
        users: sql<number>`(select count(*)::int from "user" u where not exists (select 1 from member m join organization o on o.id = m.organization_id where m.user_id = u.id and o.is_demo))`,
        week: sql<number>`(select count(*)::int from organization where not is_demo and created_at > now() - interval '7 days')`,
        month: sql<number>`(select count(*)::int from organization where not is_demo and created_at > now() - interval '30 days')`,
        demos: sql<number>`(select count(*)::int from organization where is_demo and created_at > now() - interval '30 days')`,
      })
      .from(sql`(select 1) as t`)

    const clients: ClientRow[] = await db
      .select({
        id: organization.id,
        name: organization.name,
        createdAt: organization.createdAt,
        currency: organization.currency,
        paidUntil: organization.paidUntil,
        suspendedAt: organization.suspendedAt,
        graceDays: organization.graceDays,
        reminderDays: organization.reminderDays,
        plan: organization.plan,
        price: sql<number | null>`${organization.price}::float8`,
        billingMonths: organization.billingMonths,
        billingTaxId: organization.billingTaxId,
        billingAddress: organization.billingAddress,
        ownerId: sql<string | null>`(select u.id from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        ownerName: sql<string | null>`(select u.name from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        ownerEmail: sql<string | null>`(select u.email from member m join "user" u on u.id = m.user_id where m.organization_id = ${ORG_ID} and m.role = 'owner' order by m.created_at limit 1)`,
        users: sql<number>`(select count(*)::int from member m where m.organization_id = ${ORG_ID})`,
        contacts: sql<number>`(select count(*)::int from contact c where c.organization_id = ${ORG_ID} and c.archived = false)`,
        deals: sql<number>`(select count(*)::int from deal d where d.organization_id = ${ORG_ID} and d.archived = false)`,
        // mapWith : la date brute (sans fuseau, en UTC) est convertie comme une colonne timestamp, sinon décalage d'une heure.
        lastLogin: sql<Date | null>`(select max(s.created_at) from session s join member m on m.user_id = s.user_id where m.organization_id = ${ORG_ID})`.mapWith(session.createdAt),
        agentQuota: organization.agentQuota,
        agentCalls: sql<number>`(select count(*)::int from agent_usage a where a.organization_id = ${ORG_ID} and a.created_at >= date_trunc('month', now()))`,
        agentCostUsd: sql<number>`(select coalesce(sum(a.cost_usd), 0)::float8 from agent_usage a where a.organization_id = ${ORG_ID} and a.created_at >= date_trunc('month', now()))`,
      })
      .from(organization)
      .where(eq(organization.isDemo, false))
      .orderBy(desc(organization.createdAt))

    return { totals, clients, mailEnabled: platformMailEnabled(), revenue: await revenueOverview(context.session.organizationId, clients) }
  })

const createClientInput = z.object({
  organizationName: z.string().trim().min(1, "Nom de l'entreprise requis").max(100),
  ownerName: z.string().trim().min(1, "Nom du responsable requis").max(100),
  ownerEmail: z.string().trim().toLowerCase().email("E-mail invalide"),
  password: z.string().min(8, "8 caractères minimum").max(128),
  currency: z.enum(CURRENCIES).default(DEFAULT_CURRENCY),
  /** Durée de l'abonnement en mois ; 0 = illimité. */
  months: z.number().int().min(0).max(36).default(1),
  plan: z.enum(PLANS).default("essentiel"),
})

/** Crée l'espace d'un client avec son responsable (propriétaire de cet espace). */
export const createClient = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(createClientInput)
  .handler(async ({ data }) => {
    const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.email, data.ownerEmail)).limit(1)
    if (exists) throw new Error("Un compte existe déjà avec cet e-mail.")
    const ctx = await auth.$context
    const hash = await ctx.password.hash(data.password)
    const orgId = newId()
    const userId = newId()
    await db.transaction(async (tx) => {
      await tx.insert(organization).values({
        id: orgId,
        name: data.organizationName,
        slug: `${slugify(data.organizationName)}-${orgId.slice(0, 6)}`,
        currency: data.currency,
        paidUntil: data.months > 0 ? addMonths(todayTunis(), data.months) : null,
        plan: data.plan,
      })
      await tx.insert(user).values({ id: userId, name: data.ownerName, email: data.ownerEmail })
      await tx.insert(account).values({
        id: newId(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: hash,
      })
      await tx.insert(member).values({ id: newId(), organizationId: orgId, userId, role: "owner" })
    })
    return { id: orgId }
  })

/** Réinitialise le mot de passe du responsable d'un client. */
export const resetClientPassword = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(z.object({ userId: z.string().min(1), password: z.string().min(8, "8 caractères minimum").max(128) }))
  .handler(async ({ data }) => {
    const ctx = await auth.$context
    const hash = await ctx.password.hash(data.password)
    const updated = await db
      .update(account)
      .set({ password: hash, updatedAt: new Date() })
      .where(and(eq(account.userId, data.userId), eq(account.providerId, "credential")))
      .returning({ id: account.id })
    if (updated.length === 0) throw new Error("Compte introuvable")
    return { ok: true }
  })

export type InviteRow = { email: string; note: string | null; months: number; plan: string; emailSentAt: Date | null; createdAt: Date; usedAt: Date | null }

/** E-mails autorisés à créer leur compte (les plus récents d'abord). */
export const listInvites = createServerFn({ method: "GET" })
  .middleware([platformAdminOnly])
  .handler(async (): Promise<InviteRow[]> => db.select().from(signupInvite).orderBy(desc(signupInvite.createdAt)))

const inviteInput = z.object({
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  note: z.string().trim().max(150).optional().transform((v) => v || null),
  months: z.number().int().min(0).max(36).default(1),
  plan: z.enum(PLANS).default("essentiel"),
})

async function mailInvite(email: string) {
  const res = await sendPlatformMail({ to: email, ...inviteMail() })
  if (res.sent) await db.update(signupInvite).set({ emailSentAt: new Date() }).where(eq(signupInvite.email, email))
  return res.sent
}

export const addInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(inviteInput)
  .handler(async ({ data }) => {
    const [exists] = await db.select({ id: user.id }).from(user).where(eq(user.email, data.email)).limit(1)
    if (exists) throw new Error("Un compte existe déjà avec cet e-mail.")
    const inserted = await db.insert(signupInvite).values(data).onConflictDoNothing().returning({ email: signupInvite.email })
    if (inserted.length === 0) throw new Error("Cet e-mail est déjà autorisé.")
    return { ok: true, emailSent: await mailInvite(data.email) }
  })

export const removeInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(z.object({ email: z.string().min(1) }))
  .handler(async ({ data }) => {
    await db.delete(signupInvite).where(eq(signupInvite.email, data.email))
    return { ok: true }
  })

/** Renvoie l'e-mail d'invitation (client qui ne l'a pas reçu). */
export const resendInvite = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(z.object({ email: z.string().min(1) }))
  .handler(async ({ data }) => {
    if (!platformMailEnabled()) throw new Error("L'envoi d'e-mails n'est pas configuré (SMTP).")
    if (!(await mailInvite(data.email))) throw new Error("Envoi impossible : vérifiez les réglages SMTP.")
    return { ok: true }
  })

const subscriptionInput = z.discriminatedUnion("action", [
  z.object({ orgId: z.string().min(1), action: z.literal("extend"), months: z.number().int().min(1).max(36) }),
  z.object({ orgId: z.string().min(1), action: z.literal("set"), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide") }),
  z.object({ orgId: z.string().min(1), action: z.literal("unlimited") }),
  z.object({ orgId: z.string().min(1), action: z.literal("suspend") }),
  z.object({ orgId: z.string().min(1), action: z.literal("reactivate") }),
  z.object({ orgId: z.string().min(1), action: z.literal("rules"), graceDays: z.number().int().min(0).max(60), reminderDays: z.number().int().min(0).max(60) }),
  z.object({ orgId: z.string().min(1), action: z.literal("plan"), plan: z.enum(PLANS) }),
  z.object({ orgId: z.string().min(1), action: z.literal("agentQuota"), quota: z.number().int().min(0).max(1_000_000) }),
  z.object({
    orgId: z.string().min(1),
    action: z.literal("pricing"),
    price: z.number().min(0).max(1_000_000).nullable(),
    billingMonths: z.number().int().min(1).max(36),
    billingTaxId: z.string().trim().max(60).nullable(),
    billingAddress: z.string().trim().max(300).nullable(),
  }),
])

/** Prolonger (client qui a payé), fixer une date, rendre illimité, suspendre ou réactiver un espace client. */
export const setSubscription = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(subscriptionInput)
  .handler(async ({ data, context }) => {
    if (data.orgId === context.session.organizationId && data.action === "suspend") throw new Error("Vous ne pouvez pas suspendre votre propre espace.")
    const [org] = await db.select({ paidUntil: organization.paidUntil, graceDays: organization.graceDays }).from(organization).where(eq(organization.id, data.orgId)).limit(1)
    if (!org) throw new Error("Client introuvable")
    const today = todayTunis()
    let set: Partial<typeof organization.$inferInsert> = { updatedAt: new Date() }
    if (data.action === "extend") {
      // Encore actif, ou payé pendant le délai accordé : on repart de l'échéance ; sinon d'aujourd'hui.
      const base = org.paidUntil && daysBetween(org.paidUntil, today) <= org.graceDays ? org.paidUntil : today
      set = { ...set, paidUntil: addMonths(base, data.months), suspendedAt: null, lastReminder: null }
    } else if (data.action === "set") set = { ...set, paidUntil: data.date, suspendedAt: null, lastReminder: null }
    else if (data.action === "unlimited") set = { ...set, paidUntil: null, suspendedAt: null, lastReminder: null }
    else if (data.action === "suspend") set = { ...set, suspendedAt: new Date() }
    else if (data.action === "reactivate") set = { ...set, suspendedAt: null }
    // Nouveau délai ou rappel : les e-mails déjà envoyés pour cette échéance ne repartent pas.
    else if (data.action === "rules") set = { ...set, graceDays: data.graceDays, reminderDays: data.reminderDays }
    else if (data.action === "pricing")
      set = { ...set, price: data.price === null ? null : String(data.price), billingMonths: data.billingMonths, billingTaxId: data.billingTaxId || null, billingAddress: data.billingAddress || null }
    else if (data.action === "agentQuota") set = { ...set, agentQuota: data.quota }
    else set = { ...set, plan: data.plan }
    await db.update(organization).set(set).where(eq(organization.id, data.orgId))
    return { ok: true }
  })

const paymentInput = z.object({
  orgId: z.string().min(1),
  /** Montant hors taxes de la période payée. */
  amount: z.number().min(0).max(1_000_000),
  months: z.number().int().min(1).max(36),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide"),
  method: z.enum(PAYMENT_METHODS).default("virement"),
  invoice: z.boolean().default(true),
  email: z.boolean().default(true),
})

/** Paiement reçu d'un client : prolonge l'abonnement, crée la facture (payée) dans votre facturation et l'envoie au client. */
export const recordSubscriptionPayment = createServerFn({ method: "POST" })
  .middleware([platformAdminOnly])
  .validator(paymentInput)
  .handler(async ({ data, context }) => {
    const adminOrgId = context.session.organizationId
    if (data.orgId === adminOrgId) throw new Error("Choisissez l'espace d'un client.")
    const [admin] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, adminOrgId)).limit(1)
    const currency = admin?.currency ?? "TND"
    const decimals = currencyDecimals(currency)
    const settings = data.invoice ? await ensureSettings(adminOrgId, currency) : null
    const [owner] = await db
      .select({ email: user.email })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, data.orgId), eq(member.role, "owner")))
      .orderBy(member.createdAt)
      .limit(1)

    const result = await db.transaction(async (tx) => {
      const [org] = await tx.select().from(organization).where(eq(organization.id, data.orgId)).for("update").limit(1)
      if (!org) throw new Error("Client introuvable")
      const today = todayTunis()
      // Même règle que « Prolonger » : encore actif ou payé pendant le délai, on repart de l'échéance.
      const from = org.paidUntil && daysBetween(org.paidUntil, today) <= org.graceDays ? org.paidUntil : today
      const to = addMonths(from, data.months)
      const planLabel = org.plan === "ia" ? "Pack Agent" : "Pack Essentiel"
      let invoiceId: string | null = null
      let invoiceNumber: string | null = null
      let shareToken: string | null = null
      let total = roundTo(data.amount, decimals)
      if (settings) {
        const line = { quantity: 1, unitPrice: roundTo(data.amount, decimals), taxRate: Number(settings.defaultTaxRate) }
        const totals = computeTotals([line], Number(settings.stampAmount), decimals)
        total = totals.total
        const [counter] = await tx
          .update(billingSettings)
          .set({ nextNumber: sql`${billingSettings.nextNumber} + 1` })
          .where(eq(billingSettings.organizationId, adminOrgId))
          .returning({ next: billingSettings.nextNumber, prefix: billingSettings.prefix })
        if (!counter) throw new Error("Réglages de facturation introuvables")
        invoiceId = newId()
        invoiceNumber = `${counter.prefix}-${data.paidAt.slice(0, 4)}-${String(counter.next - 1).padStart(4, "0")}`
        shareToken = newId().replace(/-/g, "")
        await tx.insert(invoice).values({
          id: invoiceId,
          organizationId: adminOrgId,
          number: invoiceNumber,
          status: "sent",
          clientName: org.name,
          clientAddress: org.billingAddress,
          clientTaxId: org.billingTaxId,
          clientEmail: owner?.email ?? null,
          issueDate: data.paidAt,
          dueDate: data.paidAt,
          template: settings.defaultTemplate,
          currency,
          subtotal: String(totals.subtotal),
          taxTotal: String(totals.taxTotal),
          stamp: String(totals.stamp),
          total: String(totals.total),
          notes: `Abonnement du ${from} au ${to}. Facture acquittée.`,
          shareToken,
        })
        await tx.insert(invoiceItem).values({
          id: newId(),
          invoiceId,
          position: 0,
          description: `Abonnement Flowproodz CRM, ${planLabel}, ${data.months} mois (du ${from} au ${to})`,
          quantity: "1",
          unitPrice: String(line.unitPrice),
          taxRate: String(line.taxRate),
        })
        await tx.insert(invoicePayment).values({ id: newId(), invoiceId, organizationId: adminOrgId, amount: String(total), paidAt: data.paidAt, method: data.method, reference: "Abonnement" })
      }
      const paymentId = newId()
      await tx.insert(subscriptionPayment).values({
        id: paymentId,
        organizationId: org.id,
        amount: String(total),
        currency,
        months: data.months,
        paidAt: data.paidAt,
        method: data.method,
        periodFrom: from,
        periodTo: to,
        invoiceId,
        invoiceNumber,
      })
      await tx.update(organization).set({ paidUntil: to, suspendedAt: null, lastReminder: null, updatedAt: new Date() }).where(eq(organization.id, org.id))
      return { paymentId, invoiceId, invoiceNumber, shareToken, total, to, orgName: org.name, issuer: settings?.legalName || "Flowproodz" }
    })

    let emailSent = false
    if (data.email && result.invoiceId && result.invoiceNumber && result.shareToken && owner?.email) {
      const mail = subscriptionInvoiceMail({ orgName: result.orgName, number: result.invoiceNumber, amount: result.total, currency, paidUntil: result.to, token: result.shareToken, issuer: result.issuer })
      emailSent = (await sendPlatformMail({ to: owner.email, ...mail })).sent
      if (emailSent) {
        const now = new Date()
        await db.update(subscriptionPayment).set({ emailedAt: now }).where(eq(subscriptionPayment.id, result.paymentId))
        await db.update(invoice).set({ emailedAt: now }).where(eq(invoice.id, result.invoiceId))
      }
    }
    return { ok: true, invoiceId: result.invoiceId, invoiceNumber: result.invoiceNumber, paidUntil: result.to, total: result.total, emailSent, ownerEmail: owner?.email ?? null }
  })
