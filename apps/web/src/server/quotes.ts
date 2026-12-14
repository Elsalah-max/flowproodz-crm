import { createServerFn } from "@tanstack/react-start"
import { and, asc, desc, eq, notInArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { agentSettings, billingSettings, company, contact, deal, invoice, invoiceItem, member, organization, quote, quoteItem, user } from "@/db/schema"
import { INVOICE_TEMPLATES, addDays, computeTotals, currencyDecimals } from "@/lib/invoice-math"
import { deriveQuoteStatus } from "@/lib/quotes"
import { todayTunis } from "@/lib/subscription"
import type { QuoteStatus } from "@/lib/quotes"
import { ensureSettings } from "./billing-core"
import { toSettings } from "./billing"
import { publicBaseUrl, sendOrgMail } from "./mailer"
import { sendPlatformMail } from "./platform-mail"
import { authed } from "./session"
import { auditS } from "./audit"
import { STAGE_PROBABILITY, idInput, newId, optText } from "./util"

type Ctx = { session: { organizationId: string; currency: string; name: string } }

const num = (v: string | null | undefined) => Number(v ?? 0)
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export type QuoteRow = {
  id: string
  number: string
  status: QuoteStatus
  clientName: string
  issueDate: string
  validUntil: string
  currency: string
  total: number
  invoiceId: string | null
}

export const listQuotes = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ today: isoDate, q: z.string().max(100).optional(), status: z.string().optional() }))
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const rows = await db.select().from(quote).where(eq(quote.organizationId, orgId)).orderBy(desc(quote.issueDate), desc(quote.number))
    const all: QuoteRow[] = rows.map((r) => ({
      id: r.id,
      number: r.number,
      status: deriveQuoteStatus(r, data.today),
      clientName: r.clientName,
      issueDate: r.issueDate,
      validUntil: r.validUntil,
      currency: r.currency,
      total: num(r.total),
      invoiceId: r.invoiceId,
    }))
    // Indicateurs : en attente de réponse, acceptés (montant), taux d'acceptation sur les devis ayant reçu une réponse.
    const sum = (list: QuoteRow[]) => list.reduce((n, r) => n + r.total, 0)
    const pending = all.filter((r) => r.status === "sent")
    const accepted = all.filter((r) => r.status === "accepted")
    const decided = all.filter((r) => r.status === "accepted" || r.status === "declined" || r.status === "expired")
    const stats = {
      pendingCount: pending.length,
      pendingTotal: sum(pending),
      acceptedCount: accepted.length,
      acceptedTotal: sum(accepted),
      rate: decided.length ? Math.round((accepted.length / decided.length) * 100) : null,
      toInvoice: accepted.filter((r) => !r.invoiceId).length,
    }
    const q = data.q?.trim().toLowerCase()
    const quotes = all
      .filter((r) => (data.status && data.status !== "all" ? r.status === data.status : true))
      .filter((r) => (q ? r.number.toLowerCase().includes(q) || r.clientName.toLowerCase().includes(q) : true))
    return { quotes, stats }
  })

function quoteOut(r: typeof quote.$inferSelect, today: string) {
  return {
    id: r.id,
    number: r.number,
    storedStatus: r.status,
    status: deriveQuoteStatus(r, today),
    companyId: r.companyId,
    contactId: r.contactId,
    clientName: r.clientName,
    clientAddress: r.clientAddress,
    clientTaxId: r.clientTaxId,
    clientEmail: r.clientEmail,
    issueDate: r.issueDate,
    validUntil: r.validUntil,
    // Mêmes noms que pour une facture : le document imprimable est partagé.
    dueDate: r.validUntil,
    template: r.template,
    currency: r.currency,
    subtotal: num(r.subtotal),
    taxTotal: num(r.taxTotal),
    stamp: num(r.stamp),
    total: num(r.total),
    paid: 0,
    balance: num(r.total),
    notes: r.notes,
    shareToken: r.shareToken,
    emailedAt: r.emailedAt,
    decidedAt: r.decidedAt,
    decidedBy: r.decidedBy,
    decisionNote: r.decisionNote,
    invoiceId: r.invoiceId,
  }
}

const itemsOf = async (quoteId: string) =>
  (await db.select().from(quoteItem).where(eq(quoteItem.quoteId, quoteId)).orderBy(asc(quoteItem.position))).map((i) => ({
    id: i.id,
    description: i.description,
    quantity: num(i.quantity),
    unitPrice: num(i.unitPrice),
    taxRate: num(i.taxRate),
  }))

export const getQuote = createServerFn({ method: "GET" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), today: isoDate }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const [r] = await db.select().from(quote).where(and(eq(quote.id, data.id), eq(quote.organizationId, c.session.organizationId))).limit(1)
    if (!r) throw new Error("Devis introuvable")
    const [ct] = r.contactId ? await db.select({ phone: contact.phone }).from(contact).where(eq(contact.id, r.contactId)).limit(1) : []
    const [inv] = r.invoiceId ? await db.select({ number: invoice.number }).from(invoice).where(eq(invoice.id, r.invoiceId)).limit(1) : []
    const settings = toSettings(await ensureSettings(c.session.organizationId, c.session.currency))
    return {
      quote: { ...quoteOut(r, data.today), contactPhone: ct?.phone ?? null, invoiceNumber: inv?.number ?? null },
      items: await itemsOf(r.id),
      issuer: settings,
    }
  })

const itemInput = z.object({
  description: z.string().trim().min(1, "La description est requise").max(300),
  quantity: z.number().min(0.001, "Quantité invalide").max(1_000_000),
  unitPrice: z.number().min(0, "Prix invalide").max(1_000_000_000),
  taxRate: z.number().min(0).max(100),
})

const saveInput = z.object({
  id: z.string().min(1).optional(),
  companyId: z.string().nullish().transform((v) => v || null),
  contactId: z.string().nullish().transform((v) => v || null),
  clientName: z.string().trim().min(1, "Le client est requis").max(200),
  clientAddress: optText(300),
  clientTaxId: optText(60),
  clientEmail: z.string().trim().toLowerCase().email("E-mail du client invalide").nullish().or(z.literal("")).transform((v) => v || null),
  issueDate: isoDate,
  validUntil: isoDate,
  template: z.enum(INVOICE_TEMPLATES),
  applyStamp: z.boolean().default(false),
  notes: optText(1000),
  items: z.array(itemInput).min(1, "Ajoutez au moins une ligne").max(100),
})

export const saveQuote = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(saveInput)
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    if (data.validUntil < data.issueDate) throw new Error("La date de validité doit être postérieure à la date du devis")
    if (data.companyId) {
      const [co] = await db.select({ id: company.id }).from(company).where(and(eq(company.id, data.companyId), eq(company.organizationId, orgId))).limit(1)
      if (!co) throw new Error("Entreprise invalide")
    }
    if (data.contactId) {
      const [ct] = await db.select({ id: contact.id }).from(contact).where(and(eq(contact.id, data.contactId), eq(contact.organizationId, orgId))).limit(1)
      if (!ct) throw new Error("Contact invalide")
    }
    const settings = await ensureSettings(orgId, c.session.currency)
    const totals = computeTotals(data.items, data.applyStamp ? num(settings.stampAmount) : 0, currencyDecimals(c.session.currency))
    const base = {
      companyId: data.companyId,
      contactId: data.contactId,
      clientName: data.clientName,
      clientAddress: data.clientAddress,
      clientTaxId: data.clientTaxId,
      clientEmail: data.clientEmail,
      issueDate: data.issueDate,
      validUntil: data.validUntil,
      template: data.template,
      subtotal: String(totals.subtotal),
      taxTotal: String(totals.taxTotal),
      stamp: String(totals.stamp),
      total: String(totals.total),
      notes: data.notes,
      updatedAt: new Date(),
    }
    return db.transaction(async (tx) => {
      let id = data.id
      if (id) {
        const [existing] = await tx.select({ status: quote.status }).from(quote).where(and(eq(quote.id, id), eq(quote.organizationId, orgId))).limit(1)
        if (!existing) throw new Error("Devis introuvable")
        if (existing.status !== "draft") throw new Error("Seul un devis en brouillon peut être modifié. Dupliquez-le pour en faire une nouvelle version.")
        await tx.update(quote).set(base).where(eq(quote.id, id))
        await tx.delete(quoteItem).where(eq(quoteItem.quoteId, id))
      } else {
        const [counter] = await tx
          .update(billingSettings)
          .set({ quoteNextNumber: sql`${billingSettings.quoteNextNumber} + 1` })
          .where(eq(billingSettings.organizationId, orgId))
          .returning({ next: billingSettings.quoteNextNumber, prefix: billingSettings.quotePrefix })
        if (!counter) throw new Error("Réglages de facturation introuvables")
        id = newId()
        await tx.insert(quote).values({
          id,
          organizationId: orgId,
          number: `${counter.prefix}-${data.issueDate.slice(0, 4)}-${String(counter.next - 1).padStart(4, "0")}`,
          status: "draft",
          currency: c.session.currency,
          shareToken: newId().replace(/-/g, ""),
          ...base,
        })
      }
      await tx.insert(quoteItem).values(
        data.items.map((i, position) => ({
          id: newId(),
          quoteId: id!,
          position,
          description: i.description,
          quantity: String(i.quantity),
          unitPrice: String(i.unitPrice),
          taxRate: String(i.taxRate),
        })),
      )
      return { id }
    })
  })

/** Envoyé (le client peut répondre en ligne), accepté ou refusé (réponse reçue par téléphone, sur place…), ou retour à « envoyé ». */
export const setQuoteStatus = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), status: z.enum(["sent", "accepted", "declined"]), note: optText(500) }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const [r] = await db.select().from(quote).where(and(eq(quote.id, data.id), eq(quote.organizationId, c.session.organizationId))).limit(1)
    if (!r) throw new Error("Devis introuvable")
    if (r.invoiceId) throw new Error("Ce devis a déjà été transformé en facture.")
    if (data.status === "sent") {
      if (num(r.total) <= 0) throw new Error("Le total doit être supérieur à zéro")
      await db.update(quote).set({ status: "sent", decidedAt: null, decidedBy: null, decisionNote: null, updatedAt: new Date() }).where(eq(quote.id, r.id))
    } else {
      if (r.status === "draft") throw new Error("Marquez d'abord le devis comme envoyé.")
      await db
        .update(quote)
        .set({ status: data.status, decidedAt: new Date(), decidedBy: c.session.name, decisionNote: data.note, updatedAt: new Date() })
        .where(eq(quote.id, r.id))
      if (data.status === "accepted") await autoWinDealForQuote(r)
    }
    return { ok: true }
  })

export const deleteQuote = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const [r] = await db.select({ status: quote.status }).from(quote).where(and(eq(quote.id, data.id), eq(quote.organizationId, orgId))).limit(1)
    if (!r) throw new Error("Devis introuvable")
    if (r.status !== "draft") throw new Error("Seul un devis en brouillon peut être supprimé.")
    await db.delete(quote).where(eq(quote.id, data.id))
    await auditS((context as unknown as { session: { organizationId: string; userId: string; name: string } }).session, "billing.quote_deleted", "Devis supprimé")
    return { ok: true }
  })

/** Nouveau brouillon identique (nouvelle version d'un devis déjà envoyé, refusé ou expiré). */
export const duplicateQuote = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), today: isoDate }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    const [r] = await db.select().from(quote).where(and(eq(quote.id, data.id), eq(quote.organizationId, orgId))).limit(1)
    if (!r) throw new Error("Devis introuvable")
    const items = await itemsOf(r.id)
    const settings = await ensureSettings(orgId, c.session.currency)
    return db.transaction(async (tx) => {
      const [counter] = await tx
        .update(billingSettings)
        .set({ quoteNextNumber: sql`${billingSettings.quoteNextNumber} + 1` })
        .where(eq(billingSettings.organizationId, orgId))
        .returning({ next: billingSettings.quoteNextNumber, prefix: billingSettings.quotePrefix })
      const id = newId()
      await tx.insert(quote).values({
        ...r,
        id,
        number: `${counter!.prefix}-${data.today.slice(0, 4)}-${String(counter!.next - 1).padStart(4, "0")}`,
        status: "draft",
        issueDate: data.today,
        validUntil: addDays(data.today, settings.quoteValidityDays),
        shareToken: newId().replace(/-/g, ""),
        emailedAt: null,
        decidedAt: null,
        decidedBy: null,
        decisionNote: null,
        invoiceId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await tx.insert(quoteItem).values(items.map((i, position) => ({ id: newId(), quoteId: id, position, description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice), taxRate: String(i.taxRate) })))
      return { id }
    })
  })

/** Crée la facture (brouillon) à partir du devis : mêmes lignes, même client. Le devis passe à « accepté ». */
export const convertQuoteToInvoice = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), today: isoDate }))
  .handler(async ({ data, context }) => {
    const c = context as unknown as Ctx
    const orgId = c.session.organizationId
    const settings = await ensureSettings(orgId, c.session.currency)
    return db.transaction(async (tx) => {
      const [r] = await tx.select().from(quote).where(and(eq(quote.id, data.id), eq(quote.organizationId, orgId))).for("update").limit(1)
      if (!r) throw new Error("Devis introuvable")
      if (r.invoiceId) throw new Error("Ce devis a déjà été transformé en facture.")
      if (r.status === "draft") throw new Error("Marquez d'abord le devis comme envoyé.")
      if (r.status === "declined") throw new Error("Ce devis a été refusé : dupliquez-le pour en faire une nouvelle version.")
      const items = await tx.select().from(quoteItem).where(eq(quoteItem.quoteId, r.id)).orderBy(asc(quoteItem.position))
      const [counter] = await tx
        .update(billingSettings)
        .set({ nextNumber: sql`${billingSettings.nextNumber} + 1` })
        .where(eq(billingSettings.organizationId, orgId))
        .returning({ next: billingSettings.nextNumber, prefix: billingSettings.prefix })
      const invoiceId = newId()
      await tx.insert(invoice).values({
        id: invoiceId,
        organizationId: orgId,
        number: `${counter!.prefix}-${data.today.slice(0, 4)}-${String(counter!.next - 1).padStart(4, "0")}`,
        status: "draft",
        companyId: r.companyId,
        contactId: r.contactId,
        clientName: r.clientName,
        clientAddress: r.clientAddress,
        clientTaxId: r.clientTaxId,
        clientEmail: r.clientEmail,
        issueDate: data.today,
        dueDate: addDays(data.today, settings.paymentTermsDays),
        template: r.template,
        currency: r.currency,
        subtotal: r.subtotal,
        taxTotal: r.taxTotal,
        stamp: r.stamp,
        total: r.total,
        notes: [`Devis ${r.number}`, r.notes].filter(Boolean).join("\n"),
        shareToken: newId().replace(/-/g, ""),
      })
      await tx.insert(invoiceItem).values(
        items.map((i) => ({ id: newId(), invoiceId, position: i.position, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, taxRate: i.taxRate })),
      )
      await tx
        .update(quote)
        .set({
          invoiceId,
          status: "accepted",
          ...(r.status === "accepted" ? {} : { decidedAt: new Date(), decidedBy: c.session.name }),
          updatedAt: new Date(),
        })
        .where(eq(quote.id, r.id))
      return { invoiceId }
    })
  })

export const sendQuoteEmail = createServerFn({ method: "POST" })
  .middleware([authed])
  .validator(z.object({ id: z.string().min(1), to: z.string().trim().toLowerCase().email("Adresse e-mail invalide"), message: optText(1000), lang: z.enum(["fr", "en"]).default("fr") }))
  .handler(async ({ data, context }) => {
    const orgId = (context as unknown as Ctx).session.organizationId
    const [r] = await db.select().from(quote).where(and(eq(quote.id, data.id), eq(quote.organizationId, orgId))).limit(1)
    if (!r) throw new Error("Devis introuvable")
    if (r.status === "draft" || !r.shareToken) throw new Error("Marquez d'abord le devis comme envoyé pour l'envoyer par e-mail.")
    const [settings] = await db.select().from(billingSettings).where(eq(billingSettings.organizationId, orgId)).limit(1)
    const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)).limit(1)
    const fr = data.lang === "fr"
    // Raison sociale des réglages de facturation, sinon le nom de l'espace.
    const issuer = settings?.legalName || org?.name || "—"
    const amount = new Intl.NumberFormat(fr ? "fr-FR" : "en-GB", { style: "currency", currency: r.currency }).format(num(r.total))
    const link = `${publicBaseUrl()}/q/${r.shareToken}`
    const until = new Intl.DateTimeFormat(fr ? "fr-FR" : "en-GB", { dateStyle: "long" }).format(new Date(`${r.validUntil}T12:00:00`))
    const subject = fr ? `Devis ${r.number} de ${issuer}` : `Quote ${r.number} from ${issuer}`
    const intro = fr ? `Veuillez trouver notre devis ${r.number}.` : `Please find our quote ${r.number}.`
    const amountLine = fr ? `Montant : ${amount}` : `Amount: ${amount}`
    const untilLine = fr ? `Valable jusqu'au ${until}` : `Valid until ${until}`
    const cta = fr ? "Vous pouvez le consulter et l'accepter en ligne, en un clic :" : "You can view and accept it online in one click:"
    const lines = [
      fr ? `Bonjour ${r.clientName},` : `Hello ${r.clientName},`,
      "",
      intro,
      ...(data.message ? ["", data.message] : []),
      "",
      amountLine,
      untilLine,
      "",
      `${cta} ${link}`,
      "",
      fr ? "Cordialement," : "Kind regards,",
      issuer,
    ]
    const messageHtml = data.message ? `<p>${esc(data.message).split("\n").join("<br>")}</p>` : ""
    const html = `<div style="font-family:Arial,sans-serif;color:#17212B;line-height:1.5"><p>${esc(lines[0]!)}</p><p>${esc(intro)}</p>${messageHtml}<p><strong>${esc(amountLine)}</strong><br>${esc(untilLine)}</p><p>${esc(cta)}</p><p><a href="${esc(link)}" style="display:inline-block;background:#FC5F00;color:#17212B;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${fr ? "Voir et accepter le devis" : "View and accept the quote"}</a></p><p>${fr ? "Cordialement," : "Kind regards,"}<br>${esc(issuer)}</p></div>`
    await sendOrgMail(orgId, { to: data.to, subject, text: lines.join("\n"), html })
    await db.update(quote).set({ clientEmail: r.clientEmail ?? data.to, emailedAt: new Date() }).where(eq(quote.id, r.id))
    return { ok: true }
  })

// ---------------------------------------------------------------------------
// Page publique : le client consulte, accepte ou refuse (lien secret, sans compte)
// ---------------------------------------------------------------------------

const tokenInput = z.string().min(16).max(64).regex(/^[a-f0-9]+$/)

// Pages publiques : la date du jour est celle du serveur, jamais celle du navigateur du client (une horloge en retard ferait accepter un devis expiré).
export const getPublicQuote = createServerFn({ method: "GET" })
  .validator(z.object({ token: tokenInput }))
  .handler(async ({ data }) => {
    const [r] = await db.select().from(quote).where(eq(quote.shareToken, data.token)).limit(1)
    if (!r || r.status === "draft") throw new Error("Devis introuvable")
    const [s] = await db.select().from(billingSettings).where(eq(billingSettings.organizationId, r.organizationId)).limit(1)
    const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, r.organizationId)).limit(1)
    const q = quoteOut(r, todayTunis())
    return {
      issuerName: s?.legalName || org?.name || "—",
      quote: {
        number: q.number,
        status: q.status,
        clientName: q.clientName,
        clientAddress: q.clientAddress,
        clientTaxId: q.clientTaxId,
        issueDate: q.issueDate,
        validUntil: q.validUntil,
        dueDate: q.dueDate,
        template: q.template,
        currency: q.currency,
        subtotal: q.subtotal,
        taxTotal: q.taxTotal,
        stamp: q.stamp,
        total: q.total,
        paid: 0,
        balance: q.total,
        notes: q.notes,
        decidedAt: q.decidedAt,
        decidedBy: q.decidedBy,
      },
      items: await itemsOf(r.id),
      issuer: s ? toSettings(s) : null,
    }
  })

// Anti-abus simple (mémoire du processus) : 10 réponses par minute et par lien.
const hits = new Map<string, { n: number; since: number }>()
function limited(key: string) {
  const now = Date.now()
  const h = hits.get(key)
  if (!h || now - h.since > 60_000) {
    hits.set(key, { n: 1, since: now })
    return false
  }
  h.n += 1
  return h.n > 10
}

export const respondToQuote = createServerFn({ method: "POST" })
  .validator(
    z.object({
      token: tokenInput,
      decision: z.enum(["accepted", "declined"]),
      name: z.string().trim().max(120).default(""),
      note: optText(500),
    }),
  )
  .handler(async ({ data }) => {
    if (limited(data.token)) throw new Error("Trop de tentatives, réessayez dans une minute.")
    if (data.decision === "accepted" && data.name.length < 2) throw new Error("Indiquez votre nom pour accepter le devis.")
    const [r] = await db.select().from(quote).where(eq(quote.shareToken, data.token)).limit(1)
    if (!r || r.status === "draft") throw new Error("Devis introuvable")
    if (r.status !== "sent") throw new Error("Ce devis a déjà reçu une réponse.")
    if (deriveQuoteStatus(r, todayTunis()) === "expired") throw new Error("Ce devis a expiré : contactez l'entreprise pour en recevoir un nouveau.")
    const decidedBy = data.name || r.clientName
    const updated = await db
      .update(quote)
      .set({ status: data.decision, decidedAt: new Date(), decidedBy, decisionNote: data.note, updatedAt: new Date() })
      .where(and(eq(quote.id, r.id), eq(quote.status, "sent")))
      .returning({ id: quote.id })
    if (updated.length === 0) throw new Error("Ce devis a déjà reçu une réponse.")
    if (data.decision === "accepted") await autoWinDealForQuote(r)
    await notifyOwner(r, data.decision, decidedBy, data.note)
    return { ok: true, status: data.decision }
  })

/** Quand un devis est accepté : passe automatiquement l'opportunité ouverte du contact à « Gagnée » (ou la crée) et active le client. */
async function autoWinDealForQuote(r: typeof quote.$inferSelect) {
  if (!r.contactId) return
  try {
    const [open] = await db
      .select({ id: deal.id, amount: deal.amount })
      .from(deal)
      .where(and(eq(deal.organizationId, r.organizationId), eq(deal.contactId, r.contactId), notInArray(deal.stage, ["Gagnée", "Perdue"])))
      .orderBy(desc(deal.updatedAt))
      .limit(1)
    let dealId: string
    if (open) {
      dealId = open.id
      const nextAmount = num(open.amount) > 0 ? open.amount : r.total
      await db
        .update(deal)
        .set({ stage: "Gagnée", probability: STAGE_PROBABILITY["Gagnée"], amount: nextAmount, updatedAt: new Date() })
        .where(eq(deal.id, open.id))
    } else {
      const [owner] = await db.select({ userId: member.userId }).from(member).where(and(eq(member.organizationId, r.organizationId), eq(member.role, "owner"))).limit(1)
      dealId = newId()
      await db.insert(deal).values({
        id: dealId,
        organizationId: r.organizationId,
        name: `Devis ${r.number} — ${r.clientName}`.slice(0, 200),
        amount: r.total,
        stage: "Gagnée",
        probability: STAGE_PROBABILITY["Gagnée"],
        contactId: r.contactId,
        ownerId: owner?.userId ?? null,
      })
    }
    const { onDealWon } = await import("./automations-core")
    await onDealWon(r.organizationId, dealId)
  } catch (e) {
    console.error("[quote] passage automatique opportunité Gagnée", e)
  }
}

/** Prévient le propriétaire de l'espace par e-mail (e-mail de la plateforme Flowproodz). */
async function notifyOwner(r: typeof quote.$inferSelect, decision: "accepted" | "declined", by: string, note: string | null) {
  try {
    const [owner] = await db
      .select({ email: user.email, lang: user.mailLang, org: organization.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(and(eq(member.organizationId, r.organizationId), eq(member.role, "owner"), eq(organization.isDemo, false)))
      .limit(1)
    if (!owner) return
    const fr = owner.lang !== "en"
    const ok = decision === "accepted"
    const amount = new Intl.NumberFormat(fr ? "fr-FR" : "en-GB", { style: "currency", currency: r.currency }).format(num(r.total))
    const subject = fr
      ? `${ok ? "✅ Devis accepté" : "Devis refusé"} : ${r.number} — ${r.clientName}`
      : `${ok ? "✅ Quote accepted" : "Quote declined"}: ${r.number} — ${r.clientName}`
    const link = `${publicBaseUrl()}/billing/quotes/${r.id}`
    const lines = [
      fr
        ? `${by} a ${ok ? "accepté" : "refusé"} le devis ${r.number} (${amount}).`
        : `${by} ${ok ? "accepted" : "declined"} quote ${r.number} (${amount}).`,
      ...(note ? ["", `${fr ? "Message" : "Message"} : ${note}`] : []),
      "",
      ok ? (fr ? "Vous pouvez maintenant le transformer en facture en un clic :" : "You can now turn it into an invoice in one click:") : fr ? "Voir le devis :" : "View the quote:",
      link,
    ]
    await sendPlatformMail({
      to: owner.email,
      subject,
      text: lines.join("\n"),
      html: `<div style="font-family:Arial,sans-serif;color:#17212B;line-height:1.5">${lines.map((l) => (l === link ? `<p><a href="${esc(link)}">${esc(link)}</a></p>` : l ? `<p>${esc(l)}</p>` : "")).join("")}</div>`,
    })
    // Alerte WhatsApp immédiate au propriétaire si son numéro WhatsApp est configuré.
    const [st] = await db.select({ ownerWhatsapp: agentSettings.ownerWhatsapp }).from(agentSettings).where(eq(agentSettings.organizationId, r.organizationId)).limit(1)
    if (st?.ownerWhatsapp) {
      const waText = ok
        ? `🎉 Deal gagné ! ${by} vient d'accepter le devis ${r.number} (${amount}).\nL'opportunité est passée automatiquement à « Gagnée ».\nTransforme-le en facture : ${link}`
        : `ℹ️ ${by} a refusé le devis ${r.number} (${amount}).${note ? `\nMotif : ${note}` : ""}\nVoir : ${link}`
      const { sendWhatsAppText } = await import("./meta-messaging")
      await sendWhatsAppText(r.organizationId, st.ownerWhatsapp, waText).catch(() => {})
    }
  } catch (e) {
    console.error("[quote] notification", e)
  }
}
