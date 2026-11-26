import { and, desc, eq, gt, inArray, notInArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { agentAction, agentChat, agentProfile, billingSettings, contact, conversation, deal, member, message, organization, quote, quoteItem } from "@/db/schema"
import { addDays, computeTotals, currencyDecimals } from "@/lib/invoice-math"
import { answersFromModel, computeGridQuote, sanitizeGrid } from "@/lib/price-grid"
import { todayTunis } from "@/lib/subscription"
import { ensureSettings } from "./billing-core"
import { sendOrgMail, publicBaseUrl } from "./mailer"
import { sendWhatsAppText, whatsappConnection } from "./meta-messaging"
import { STAGE_PROBABILITY, newId } from "./util"

// DEVIS CALCULÉ PAR LE LOGICIEL à partir de la grille de prix d'une offre, puis envoyé au client APRÈS la validation du propriétaire (OUI sur WhatsApp).
// Le modèle ne fournit que les RÉPONSES du client (nombre de pages, paiement en ligne…) : jamais un prix, jamais un total.

const ownerChatId = (orgId: string) => `wa-owner-${orgId}`
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim()
const nameOf = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim()
const fmt = (n: number, currency: string) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(n)} ${currency}`.replace(/[  ]/g, " ")

/** Adresse publique : variable d'environnement, sinon en-têtes de la requête ; jamais d'erreur ici. */
const baseUrl = () => {
  try {
    return publicBaseUrl()
  } catch {
    return (process.env.BETTER_AUTH_URL ?? "").replace(/\/$/, "")
  }
}

export type QuoteRequest = { offer?: unknown; ready?: unknown; answers?: unknown } | null | undefined
export type PrepareResult = { status: "proposed" | "skipped" | "incomplete" | "error"; reason?: string; total?: number; actionId?: string }

/**
 * Le modèle dit « j'ai toutes les réponses » : le LOGICIEL calcule, enregistre une action en attente de validation et prévient le propriétaire.
 * Rien n'est envoyé au client à ce stade. Une demande incomplète ou impossible ne crée rien (jamais de devis inventé).
 */
export async function prepareGridQuote(orgId: string, convId: string, contactId: string | null, request: QuoteRequest, notify: (text: string) => Promise<void>, lastCustomer = ""): Promise<PrepareResult> {
  if (!request || !contactId) return { status: "skipped" }
  const [p] = await db.select({ offers: agentProfile.offers }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  const wanted = fold(String(request.offer ?? ""))
  const all = p?.offers ?? []
  // Nom exact d'abord ; sinon un nom qui contient l'autre ; sinon la seule offre qui a une grille (le modèle écrit parfois le nom de l'offre un peu différemment).
  const withGrid = all.filter((o) => o.name && sanitizeGrid((o as { grid?: unknown }).grid))
  // Mots significatifs d'un nom d'offre (sans « de », « pour », « le »…) : « site web pour agence de voyage » ≈ « Site web agence de voyage ».
  const words = (x: string) => new Set(fold(x).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^(pour|les|des|une|avec|sur|par|aux)$/.test(w)))
  const overlap = (a: string, b: string) => {
    const A = words(a), B = words(b)
    if (!A.size || !B.size) return 0
    let common = 0
    for (const w of A) if (B.has(w)) common++
    return common / Math.max(A.size, B.size)
  }
  const close = wanted ? withGrid.filter((o) => fold(o.name).includes(wanted) || wanted.includes(fold(o.name)) || overlap(o.name, wanted) >= 0.75) : []
  const offer = all.find((o) => o.name && fold(o.name) === wanted) ?? (close.length === 1 ? close[0] : undefined) ?? (!wanted && withGrid.length === 1 ? withGrid[0] : undefined)
  const grid = offer ? sanitizeGrid((offer as { grid?: unknown }).grid) : null
  if (!offer || !grid) return { status: "skipped", reason: "offre sans grille de prix" }
  const answers = answersFromModel(grid, request.answers)
  const calcTry = computeGridQuote(grid, answers)
  // « ready » du modèle OU toutes les réponses valides et le client vient de demander le devis : le logiciel décide, le propriétaire valide de toute façon.
  if (request.ready !== true && !(calcTry.complete && /\bdevis\b/i.test(lastCustomer))) return { status: "skipped", reason: "pas prêt" }

  const calc = calcTry
  if (!calc.complete) return { status: "incomplete", reason: calc.missing.length ? `réponses manquantes : ${calc.missing.join(", ")}` : `réponses impossibles : ${calc.invalid.map((x) => `${x.key} (${x.reason})`).join(" ; ")}` }

  const [c] = await db.select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  const [conv] = await db.select({ id: conversation.id }).from(conversation).where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId), eq(conversation.contactId, contactId))).limit(1)
  const [org] = await db.select({ currency: organization.currency }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [owner] = await db.select({ userId: member.userId }).from(member).where(and(eq(member.organizationId, orgId), eq(member.role, "owner"))).limit(1)
  if (!c || !conv || !owner) return { status: "error", reason: "contact, conversation ou propriétaire introuvable" }
  const currency = org?.currency ?? "TND"

  // La même demande n'est pas proposée deux fois : une proposition identique en attente (12 h) est conservée, une proposition différente la remplace.
  const chatId = ownerChatId(orgId)
  await db.insert(agentChat).values({ id: chatId, organizationId: orgId, userId: owner.userId, title: "WhatsApp" }).onConflictDoNothing()
  const pending = await db
    .select()
    .from(agentAction)
    .where(and(eq(agentAction.organizationId, orgId), eq(agentAction.conversationId, convId), eq(agentAction.kind, "quote_send"), eq(agentAction.status, "pending"), gt(agentAction.createdAt, new Date(Date.now() - 12 * 3_600_000))))
  const signature = JSON.stringify([offer.name, calc.total])
  const same = pending.find((x) => JSON.stringify([(x.payload as { offer?: string }).offer, (x.payload as { total?: number }).total]) === signature)
  if (same) return { status: "skipped", reason: "déjà proposé", total: calc.total, actionId: same.id }
  if (pending.length) await db.update(agentAction).set({ status: "cancelled", decidedAt: new Date() }).where(inArray(agentAction.id, pending.map((x) => x.id)))

  const payload = { contact_id: c.id, conversation_id: conv.id, offer: offer.name, currency, total: calc.total, lines: calc.lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unitPrice })) }
  const id = newId()
  await db.insert(agentAction).values({ id, organizationId: orgId, source: "inbox", conversationId: conv.id, chatId, kind: "quote_send", payload, summary: `Envoyer à ${nameOf(c)} un devis « ${offer.name} » de ${fmt(calc.total, currency)} HT` })
  const detail = calc.lines.map((l) => `• ${l.description}${l.quantity !== 1 ? ` × ${l.quantity}` : ""} : ${fmt(l.quantity * l.unitPrice, currency)}`).join("\n")
  await notify(`📄 Devis prêt pour ${nameOf(c)} — ${offer.name}\n${detail}\nTotal HT : ${fmt(calc.total, currency)} (TVA et timbre en plus, selon vos réglages).\nRéponds OUI pour l'envoyer à ${c.firstName} maintenant, ou NON pour annuler.`)
  return { status: "proposed", total: calc.total, actionId: id }
}

/**
 * Exécute l'action « quote_send » confirmée par le propriétaire : crée le devis (numéro, TVA, timbre selon les réglages de facturation),
 * l'envoie au client avec le lien public pour le consulter et l'accepter, puis place l'opportunité à l'étape « Proposition ».
 * Le devis reste en brouillon si l'envoi échoue : rien n'est perdu et l'erreur est expliquée au propriétaire.
 */
export async function executeQuoteSend(orgId: string, actor: { id: string; name: string; currency: string }, p: Record<string, unknown>): Promise<{ result: string; link?: string }> {
  const contactId = String(p.contact_id ?? "")
  const [c] = await db.select().from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  if (!c) throw new Error("Contact introuvable")
  const [conv] = await db.select({ id: conversation.id }).from(conversation).where(and(eq(conversation.id, String(p.conversation_id ?? "")), eq(conversation.organizationId, orgId), eq(conversation.contactId, c.id))).limit(1)
  const settings = await ensureSettings(orgId, actor.currency)
  const currency = actor.currency
  const lines = (Array.isArray(p.lines) ? p.lines : []).slice(0, 50).map((l) => {
    const x = l as Record<string, unknown>
    return { description: String(x.description ?? "Prestation").slice(0, 300), quantity: Math.max(0.001, Number(x.quantity) || 1), unitPrice: Math.max(0, Number(x.unit_price) || 0), taxRate: Number(settings.defaultTaxRate) }
  })
  if (!lines.length) throw new Error("Le devis n'a pas de ligne")
  const totals = computeTotals(lines, Number(settings.stampAmount), currencyDecimals(currency))
  const today = todayTunis()
  const offerName = String(p.offer ?? "Prestation").slice(0, 150)
  const { id, number, token } = await db.transaction(async (tx) => {
    const [counter] = await tx
      .update(billingSettings)
      .set({ quoteNextNumber: sql`${billingSettings.quoteNextNumber} + 1` })
      .where(eq(billingSettings.organizationId, orgId))
      .returning({ next: billingSettings.quoteNextNumber, prefix: billingSettings.quotePrefix })
    if (!counter) throw new Error("Réglages de facturation introuvables")
    const qid = newId()
    const qnumber = `${counter.prefix}-${today.slice(0, 4)}-${String(counter.next - 1).padStart(4, "0")}`
    const shareToken = newId().replace(/-/g, "")
    await tx.insert(quote).values({
      id: qid,
      organizationId: orgId,
      number: qnumber,
      status: "draft",
      contactId: c.id,
      clientName: nameOf(c),
      clientEmail: c.email,
      issueDate: today,
      validUntil: addDays(today, settings.quoteValidityDays),
      template: settings.defaultTemplate,
      currency,
      subtotal: String(totals.subtotal),
      taxTotal: String(totals.taxTotal),
      stamp: String(totals.stamp),
      total: String(totals.total),
      notes: `Devis préparé par l'Agent à partir de la grille de prix : ${offerName}.`,
      shareToken,
    })
    await tx.insert(quoteItem).values(lines.map((l, position) => ({ id: newId(), quoteId: qid, position, description: l.description, quantity: String(l.quantity), unitPrice: String(l.unitPrice), taxRate: String(l.taxRate) })))
    return { id: qid, number: qnumber, token: shareToken }
  })

  // Envoi : WhatsApp si le numéro et la connexion existent, sinon e-mail. Le devis n'est « envoyé » qu'une fois l'envoi réussi.
  const link = `${baseUrl()}/q/${token}`
  const text = `Bonjour ${c.firstName}, voici votre devis ${number} pour « ${offerName} » : ${fmt(totals.total, currency)} TTC. Vous pouvez le consulter et l'accepter en ligne : ${link}`
  let sentVia: "whatsapp" | "email"
  let wamid: string | null = null
  if (c.phone && (await whatsappConnection(orgId))) {
    wamid = await sendWhatsAppText(orgId, c.phone, text)
    sentVia = "whatsapp"
  } else if (c.email) {
    await sendOrgMail(orgId, { to: c.email, subject: `Devis ${number}`, text: `${text}\n\nCordialement` })
    sentVia = "email"
  } else throw new Error(`Le devis ${number} est prêt en brouillon, mais ce contact n'a ni WhatsApp ni e-mail : envoyez-le à la main.`)
  await db.update(quote).set({ status: "sent" }).where(eq(quote.id, id))
  if (conv)
    await db.insert(message).values({ id: newId(), conversationId: conv.id, content: text, authorName: `${actor.name} (Agent)`, byAgent: true, delivery: sentVia, sentTo: sentVia === "whatsapp" ? c.phone : c.email, externalId: wamid, deliveryStatus: wamid ? "sent" : null })

  // Le deal avance : une opportunité ouverte passe à « Proposition », sinon elle est créée.
  const [open] = await db
    .select({ id: deal.id })
    .from(deal)
    .where(and(eq(deal.organizationId, orgId), eq(deal.contactId, c.id), eq(deal.archived, false), notInArray(deal.stage, ["Gagnée", "Perdue"])))
    .orderBy(desc(deal.createdAt))
    .limit(1)
  const amount = String(Number(p.total) || totals.subtotal)
  if (open) await db.update(deal).set({ stage: "Proposition", probability: STAGE_PROBABILITY.Proposition, amount, updatedAt: new Date() }).where(eq(deal.id, open.id))
  else await db.insert(deal).values({ id: newId(), organizationId: orgId, name: `${offerName} — ${nameOf(c)}`, amount, stage: "Proposition", probability: STAGE_PROBABILITY.Proposition, contactId: c.id, ownerId: actor.id, source: "Agent" })
  return { result: `Devis ${number} envoyé à ${nameOf(c)} par ${sentVia === "whatsapp" ? "WhatsApp" : "e-mail"} (${fmt(totals.total, currency)} TTC). L'opportunité est à l'étape Proposition.`, link: `/billing/quotes/${id}` }
}
