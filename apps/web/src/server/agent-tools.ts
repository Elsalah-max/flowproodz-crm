import { and, asc, desc, eq, ilike, inArray, lt, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  activity,
  agentAction,
  billingSettings,
  contact,
  contactCampaign,
  contactDocument,
  contactNote,
  conversation,
  deal,
  invoice,
  invoicePayment,
  message,
  quote,
  quoteItem,
  user,
} from "@/db/schema"
import { addDays, computeTotals, currencyDecimals, netToPay, roundTo } from "@/lib/invoice-math"
import { todayTunis } from "@/lib/subscription"
import { onDealWon } from "./automations-core"
import { ensureSettings } from "./billing-core"
import { sendOrgMail } from "./mailer"
import { sendWhatsAppText } from "./meta-messaging"
import { DEAL_STAGES, STAGE_PROBABILITY, newId } from "./util"
import type { DealStage } from "./util"
import type { ToolDef } from "./agent-llm"

// Outils de l'Agent dans la discussion : lecture du CRM, et actions proposées (exécutées après confirmation).

export type ToolCtx = { orgId: string; userId: string; userName: string; currency: string; chatId: string }

const s = (props: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties: props, required })
const str = (description: string) => ({ type: "string", description })

export const CHAT_TOOLS: ToolDef[] = [
  { name: "search_contacts", description: "Cherche des contacts (nom, e-mail, téléphone, entreprise). Sans texte : les plus récents.", inputSchema: s({ query: str("Texte à chercher"), status: { type: "string", enum: ["prospect", "actif", "inactif"] } }) },
  { name: "get_contact", description: "Fiche complète d'un contact : coordonnées, notes, opportunités, tâches, factures, devis, derniers messages.", inputSchema: s({ contact_id: str("Identifiant du contact") }, ["contact_id"]) },
  { name: "search_deals", description: "Opportunités de vente (pipeline), filtrables par étape ou texte.", inputSchema: s({ query: str("Texte à chercher"), stage: { type: "string", enum: [...DEAL_STAGES] } }) },
  { name: "list_tasks", description: "Tâches et rendez-vous : en retard, aujourd'hui ou à venir.", inputSchema: s({ when: { type: "string", enum: ["overdue", "today", "upcoming"] } }, ["when"]) },
  { name: "billing_overview", description: "Chiffres de facturation : facturé et encaissé ce mois et cette année, reste à encaisser, factures en retard (liste).", inputSchema: s({}) },
  { name: "list_open_conversations", description: "Conversations ouvertes de l'Inbox avec le dernier message.", inputSchema: s({}) },
  { name: "stale_prospects", description: "Prospects sans activité (tâche, note ou message) depuis N jours.", inputSchema: s({ days: { type: "integer", minimum: 1, maximum: 365 } }, ["days"]) },
  {
    name: "find_prospect_to_call",
    description:
      "Trouve le MEILLEUR prospect à appeler maintenant : classe tous les prospects par informations réelles disponibles (notes, documents, campagne, messages échangés) et renvoie le plus qualifié avec son contexte complet (notes, documents, campagne). À utiliser à chaque fois qu'on te demande « donne-moi un prospect à appeler » (jamais search_contacts pour ça, qui ne donne aucun contexte). Si aucun prospect n'a d'information exploitable, le dit clairement au lieu d'en proposer un au hasard : ne fabrique jamais une raison d'appeler qui ne figure pas dans ses notes/documents/campagne.",
    inputSchema: s({}),
  },
  // --- actions : jamais exécutées directement, l'utilisateur confirme ---
  { name: "propose_create_task", description: "PROPOSE de créer une tâche (l'utilisateur confirme ensuite).", inputSchema: s({ title: str("Titre"), due_date: str("Échéance AAAA-MM-JJ"), contact_id: str("Contact lié (facultatif)"), type: { type: "string", enum: ["Tâche", "Appel", "Rendez-vous"] } }, ["title"]) },
  { name: "propose_add_note", description: "PROPOSE d'ajouter une note sur la fiche d'un contact.", inputSchema: s({ contact_id: str("Contact"), text: str("Contenu de la note") }, ["contact_id", "text"]) },
  { name: "propose_create_contact", description: "PROPOSE de créer un contact (prospect).", inputSchema: s({ first_name: str("Prénom"), last_name: str("Nom"), email: str("E-mail"), phone: str("Téléphone") }, ["first_name"]) },
  {
    name: "propose_move_deal",
    description:
      "PROPOSE de changer l'étape d'une opportunité, ou de remettre à jour la date de dernier contact d'une opportunité qui n'a pas changé d'étape (même étape qu'avant) : utile quand l'utilisateur rapporte une action réelle (appel fait, relance) sur une opportunité déjà ouverte.",
    inputSchema: s({ deal_id: str("Opportunité"), stage: { type: "string", enum: [...DEAL_STAGES] } }, ["deal_id", "stage"]),
  },
  {
    name: "propose_quote_draft",
    description: "PROPOSE de préparer un devis en BROUILLON pour un contact, avec les prix des offres de l'entreprise. Il n'est pas envoyé au client.",
    inputSchema: s(
      {
        contact_id: str("Contact"),
        lines: { type: "array", items: s({ description: str("Ligne"), quantity: { type: "number" }, unit_price: { type: "number", description: "Prix unitaire HT" }, tax_rate: { type: "number", description: "TVA en %" } }, ["description", "quantity", "unit_price"]) },
        notes: str("Remarque sur le devis"),
      },
      ["contact_id", "lines"],
    ),
  },
  {
    name: "propose_send_email",
    description: "PROPOSE d'envoyer un e-mail à un contact. Rédige l'objet et le corps complets, prêts à envoyer (utilise les offres/prix/ton de l'entreprise, n'invente rien qui n'y figure pas).",
    inputSchema: s({ contact_id: str("Contact destinataire"), subject: str("Objet de l'e-mail"), body: str("Corps complet du message, prêt à envoyer") }, ["contact_id", "subject", "body"]),
  },
  {
    name: "propose_send_whatsapp",
    description:
      "PROPOSE d'envoyer un message WhatsApp à un contact. Rédige un message complet, court (style WhatsApp), prêt à envoyer. Impossible si le contact n'a pas écrit depuis plus de 24h (règle WhatsApp) : l'envoi échouera alors et le dira clairement.",
    inputSchema: s({ contact_id: str("Contact destinataire"), text: str("Message complet, court, prêt à envoyer") }, ["contact_id", "text"]),
  },
  {
    name: "propose_create_deal",
    description:
      "PROPOSE de créer une opportunité (pipeline de vente) pour un contact qu'on vient d'engager réellement (appel fait, présentation envoyée, rendez-vous pris). À utiliser quand l'utilisateur rapporte une action concrète sur un contact et qu'aucune opportunité ouverte n'existe déjà pour lui (vérifie avec search_deals avant).",
    inputSchema: s({ contact_id: str("Contact"), name: str("Nom de l'opportunité (ex. « Présentation envoyée »)"), stage: { type: "string", enum: [...DEAL_STAGES] } }, ["contact_id", "stage"]),
  },
]

type In = Record<string, unknown>
const txt = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "")
const json = (v: unknown) => JSON.stringify(v)
const name = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim()

async function contactOf(orgId: string, id: string) {
  const [c] = await db.select().from(contact).where(and(eq(contact.id, id), eq(contact.organizationId, orgId))).limit(1)
  return c
}

/** Exécute un outil de lecture, ou enregistre une action à confirmer. Le résultat est renvoyé au modèle (texte JSON). */
export async function runChatTool(ctx: ToolCtx, toolName: string, input: In): Promise<{ text: string; actionId?: string }> {
  const { orgId } = ctx
  switch (toolName) {
    case "search_contacts": {
      const q = txt(input.query, 100)
      const where = [eq(contact.organizationId, orgId), eq(contact.archived, false)]
      if (q) where.push(or(ilike(contact.firstName, `%${q}%`), ilike(contact.lastName, `%${q}%`), ilike(contact.email, `%${q}%`), ilike(contact.phone, `%${q}%`), ilike(sql`${contact.firstName} || ' ' || ${contact.lastName}`, `%${q}%`))!)
      if (typeof input.status === "string") where.push(eq(contact.status, input.status))
      const rows = await db.select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone, status: contact.status, source: contact.source, createdAt: contact.createdAt }).from(contact).where(and(...where)).orderBy(desc(contact.createdAt)).limit(15)
      return { text: json(rows.map((r) => ({ id: r.id, nom: name(r), email: r.email, telephone: r.phone, statut: r.status, source: r.source, cree_le: r.createdAt.toISOString().slice(0, 10) }))) }
    }
    case "get_contact": {
      const c = await contactOf(orgId, txt(input.contact_id, 64))
      if (!c) return { text: json({ erreur: "Contact introuvable" }) }
      const [notes, deals, tasks, invoices, quotes, convs, campaigns, documents, owner] = await Promise.all([
        db.select({ content: contactNote.content, at: contactNote.createdAt }).from(contactNote).where(eq(contactNote.contactId, c.id)).orderBy(desc(contactNote.createdAt)).limit(8),
        db.select({ id: deal.id, name: deal.name, amount: deal.amount, stage: deal.stage }).from(deal).where(and(eq(deal.contactId, c.id), eq(deal.archived, false))).limit(10),
        db.select({ title: activity.title, type: activity.type, due: activity.dueDate, done: activity.done }).from(activity).where(eq(activity.contactId, c.id)).orderBy(desc(activity.createdAt)).limit(8),
        db.select({ number: invoice.number, status: invoice.status, total: invoice.total, issueDate: invoice.issueDate }).from(invoice).where(eq(invoice.contactId, c.id)).orderBy(desc(invoice.issueDate)).limit(8),
        db.select({ number: quote.number, status: quote.status, total: quote.total }).from(quote).where(eq(quote.contactId, c.id)).orderBy(desc(quote.issueDate)).limit(8),
        db.select({ id: conversation.id, channel: conversation.channel }).from(conversation).where(eq(conversation.contactId, c.id)).limit(5),
        db
          .select({ name: contactCampaign.name, platform: contactCampaign.platform, budget: contactCampaign.budget, status: contactCampaign.status, startDate: contactCampaign.startDate, endDate: contactCampaign.endDate, results: contactCampaign.results })
          .from(contactCampaign)
          .where(eq(contactCampaign.contactId, c.id))
          .orderBy(desc(contactCampaign.startDate))
          .limit(15),
        db.select({ name: contactDocument.name, textContent: contactDocument.textContent }).from(contactDocument).where(eq(contactDocument.contactId, c.id)).limit(15),
        c.ownerId ? db.select({ name: user.name }).from(user).where(eq(user.id, c.ownerId)).limit(1) : Promise.resolve([]),
      ])
      const msgs = convs.length
        ? await db.select({ content: message.content, fromCustomer: message.fromCustomer, at: message.createdAt }).from(message).where(inArray(message.conversationId, convs.map((x) => x.id))).orderBy(desc(message.createdAt)).limit(8)
        : []
      return {
        text: json({
          id: c.id,
          nom: name(c),
          email: c.email,
          telephone: c.phone,
          statut: c.status,
          source: c.source,
          responsable: owner[0]?.name ?? null,
          client_depuis: c.clientSince,
          notes: notes.map((n) => `${n.at.toISOString().slice(0, 10)} : ${n.content.slice(0, 400)}`),
          opportunites: deals,
          taches: tasks.map((t) => ({ ...t, due: t.due?.toISOString().slice(0, 10) ?? null })),
          factures: invoices,
          devis: quotes,
          campagnes: campaigns,
          documents: documents.map((d) => (d.textContent ? `${d.name} : ${d.textContent.slice(0, 1500)}` : d.name)),
          derniers_messages: msgs.reverse().map((m) => `${m.at.toISOString().slice(0, 16)} ${m.fromCustomer ? "client" : "équipe"} : ${m.content.slice(0, 300)}`),
        }),
      }
    }
    case "search_deals": {
      const where = [eq(deal.organizationId, orgId), eq(deal.archived, false)]
      const q = txt(input.query, 100)
      if (q) where.push(ilike(deal.name, `%${q}%`))
      if (typeof input.stage === "string") where.push(eq(deal.stage, input.stage))
      const rows = await db.select({ id: deal.id, name: deal.name, amount: deal.amount, stage: deal.stage, contactId: deal.contactId, updatedAt: deal.updatedAt }).from(deal).where(and(...where)).orderBy(desc(deal.updatedAt)).limit(20)
      return { text: json(rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString().slice(0, 10) }))) }
    }
    case "list_tasks": {
      const today = todayTunis()
      const start = new Date(`${today}T00:00:00+01:00`)
      const end = new Date(`${addDays(today, 1)}T00:00:00+01:00`)
      const when = input.when === "overdue" ? lt(activity.dueDate, start) : input.when === "today" ? and(sql`${activity.dueDate} >= ${start}`, lt(activity.dueDate, end)) : sql`${activity.dueDate} >= ${end}`
      const rows = await db
        .select({ title: activity.title, type: activity.type, due: activity.dueDate, contactId: activity.contactId })
        .from(activity)
        .where(and(eq(activity.organizationId, orgId), eq(activity.done, false), when))
        .orderBy(asc(activity.dueDate))
        .limit(25)
      return { text: json(rows.map((r) => ({ ...r, due: r.due?.toISOString().slice(0, 16) ?? null }))) }
    }
    case "billing_overview": {
      const today = todayTunis()
      const month = today.slice(0, 7)
      const year = today.slice(0, 4)
      const decimals = currencyDecimals(ctx.currency)
      const invs = await db.select().from(invoice).where(and(eq(invoice.organizationId, orgId), eq(invoice.status, "sent")))
      const pays = await db.select({ invoiceId: invoicePayment.invoiceId, amount: invoicePayment.amount, paidAt: invoicePayment.paidAt }).from(invoicePayment).where(eq(invoicePayment.organizationId, orgId))
      const paid = new Map<string, number>()
      for (const p of pays) paid.set(p.invoiceId, (paid.get(p.invoiceId) ?? 0) + Number(p.amount))
      const sum = (xs: number[]) => roundTo(xs.reduce((a, b) => a + b, 0), decimals)
      const open = invs.map((i) => ({ i, balance: roundTo(netToPay(Number(i.total), Number(i.withholding), decimals) - (paid.get(i.id) ?? 0), decimals) })).filter((x) => x.balance > 0)
      return {
        text: json({
          monnaie: ctx.currency,
          facture_ce_mois: sum(invs.filter((i) => i.issueDate.startsWith(month)).map((i) => Number(i.total))),
          facture_cette_annee: sum(invs.filter((i) => i.issueDate.startsWith(year)).map((i) => Number(i.total))),
          encaisse_ce_mois: sum(pays.filter((p) => p.paidAt.startsWith(month)).map((p) => Number(p.amount))),
          encaisse_cette_annee: sum(pays.filter((p) => p.paidAt.startsWith(year)).map((p) => Number(p.amount))),
          reste_a_encaisser: sum(open.map((x) => x.balance)),
          factures_en_retard: open.filter((x) => x.i.dueDate < today).slice(0, 15).map((x) => ({ numero: x.i.number, client: x.i.clientName, echeance: x.i.dueDate, reste: x.balance })),
        }),
      }
    }
    case "list_open_conversations": {
      const convs = await db.select({ id: conversation.id, subject: conversation.subject, channel: conversation.channel, contactId: conversation.contactId, updatedAt: conversation.updatedAt }).from(conversation).where(and(eq(conversation.organizationId, orgId), eq(conversation.status, "open"))).orderBy(desc(conversation.updatedAt)).limit(15)
      const out = []
      for (const c of convs) {
        const [last] = await db.select({ content: message.content, fromCustomer: message.fromCustomer }).from(message).where(eq(message.conversationId, c.id)).orderBy(desc(message.createdAt)).limit(1)
        out.push({ ...c, updatedAt: c.updatedAt.toISOString().slice(0, 16), dernier_message: last ? `${last.fromCustomer ? "client" : "équipe"} : ${last.content.slice(0, 200)}` : null })
      }
      return { text: json(out) }
    }
    case "stale_prospects": {
      const days = Math.min(365, Math.max(1, Number(input.days) || 7))
      const since = new Date(Date.now() - days * 86_400_000)
      const rows = await db.execute(sql`
        select c.id, c.first_name, c.last_name, c.email, c.phone, c.created_at
        from contact c
        where c.organization_id = ${orgId} and c.archived = false and c.status = 'prospect' and c.created_at < ${since}
          and not exists (select 1 from activity a where a.contact_id = c.id and a.created_at >= ${since})
          and not exists (select 1 from contact_note n where n.contact_id = c.id and n.created_at >= ${since})
          and not exists (select 1 from conversation v join message m on m.conversation_id = v.id where v.contact_id = c.id and m.created_at >= ${since})
        order by c.created_at desc limit 25`)
      return { text: json(rows.rows.map((r) => ({ id: r.id, nom: `${r.first_name} ${r.last_name}`.trim(), email: r.email, telephone: r.phone }))) }
    }
    case "find_prospect_to_call": {
      const ranked = await db.execute(sql`
        with p as (
          select c.id, c.first_name, c.last_name, c.phone, c.email, c.source, c.created_at,
            (select count(*) from contact_note n where n.contact_id = c.id)::int as notes_count,
            (select count(*) from contact_document d where d.contact_id = c.id)::int as docs_count,
            (select count(*) from contact_campaign cc where cc.contact_id = c.id)::int as campaigns_count,
            (select count(*) from conversation v join message m on m.conversation_id = v.id where v.contact_id = c.id)::int as messages_count
          from contact c
          where c.organization_id = ${orgId} and c.archived = false and c.status = 'prospect'
        )
        select *, (notes_count + docs_count + campaigns_count + messages_count) as signal
        from p
        order by signal desc, created_at desc
        limit 8`)
      const rows = ranked.rows as Array<{ id: string; first_name: string; last_name: string; phone: string | null; email: string | null; source: string | null; signal: number }>
      if (!rows.length) return { text: json({ info: "Aucun prospect dans le CRM pour l'instant." }) }
      const qualified = rows.filter((r) => Number(r.signal) > 0)
      if (!qualified.length) {
        return {
          text: json({
            info: `Aucun prospect n'a encore d'information exploitable (ni note, ni document, ni campagne, ni message échangé). ${rows.length} prospect(s) existent mais sans contexte — ne pas en proposer un comme s'il y avait une raison de l'appeler.`,
            prospects_sans_contexte: rows.slice(0, 5).map((r) => ({ id: r.id, nom: `${r.first_name} ${r.last_name}`.trim(), telephone: r.phone })),
          }),
        }
      }
      const top = qualified[0]!
      const [notes, docs, campaigns] = await Promise.all([
        db.select({ content: contactNote.content, at: contactNote.createdAt }).from(contactNote).where(eq(contactNote.contactId, top.id)).orderBy(desc(contactNote.createdAt)).limit(5),
        db.select({ name: contactDocument.name, textContent: contactDocument.textContent }).from(contactDocument).where(eq(contactDocument.contactId, top.id)).limit(3),
        db.select({ name: contactCampaign.name, platform: contactCampaign.platform, results: contactCampaign.results }).from(contactCampaign).where(eq(contactCampaign.contactId, top.id)).limit(3),
      ])
      return {
        text: json({
          id: top.id,
          nom: `${top.first_name} ${top.last_name}`.trim(),
          telephone: top.phone,
          email: top.email,
          source: top.source,
          notes: notes.map((n) => `${n.at.toISOString().slice(0, 10)} : ${n.content.slice(0, 300)}`),
          documents: docs.map((d) => (d.textContent ? `${d.name} : ${d.textContent.slice(0, 500)}` : d.name)),
          campagnes: campaigns,
          autres_prospects_qualifies: qualified.slice(1, 4).map((r) => ({ id: r.id, nom: `${r.first_name} ${r.last_name}`.trim() })),
        }),
      }
    }
  }
  if (toolName.startsWith("propose_")) return proposeAction(ctx, toolName.slice("propose_".length), input)
  return { text: json({ erreur: `Outil inconnu : ${toolName}` }) }
}

/** Enregistre l'action à confirmer, avec une phrase claire pour l'utilisateur. */
async function proposeAction(ctx: ToolCtx, kind: string, input: In): Promise<{ text: string; actionId?: string }> {
  let summary = ""
  if (kind === "create_task") summary = `Créer la tâche « ${txt(input.title, 200)} »${txt(input.due_date, 10) ? ` pour le ${txt(input.due_date, 10)}` : ""}`
  else if (kind === "add_note") {
    const c = await contactOf(ctx.orgId, txt(input.contact_id, 64))
    if (!c) return { text: json({ erreur: "Contact introuvable" }) }
    summary = `Ajouter une note sur la fiche de ${name(c)} : « ${txt(input.text, 200)} »`
  } else if (kind === "create_contact") summary = `Créer le contact ${txt(input.first_name, 100)} ${txt(input.last_name, 100)}`.trim()
  else if (kind === "move_deal") {
    const [d] = await db.select({ name: deal.name }).from(deal).where(and(eq(deal.id, txt(input.deal_id, 64)), eq(deal.organizationId, ctx.orgId))).limit(1)
    if (!d) return { text: json({ erreur: "Opportunité introuvable" }) }
    summary = `Passer « ${d.name} » à l'étape ${txt(input.stage, 30)}`
  } else if (kind === "quote_draft") {
    const c = await contactOf(ctx.orgId, txt(input.contact_id, 64))
    if (!c) return { text: json({ erreur: "Contact introuvable" }) }
    const lines = Array.isArray(input.lines) ? input.lines : []
    if (!lines.length) return { text: json({ erreur: "Le devis doit avoir au moins une ligne" }) }
    summary = `Préparer un devis en brouillon pour ${name(c)} (${lines.length} ligne${lines.length > 1 ? "s" : ""})`
  } else if (kind === "send_email") {
    const c = await contactOf(ctx.orgId, txt(input.contact_id, 64))
    if (!c) return { text: json({ erreur: "Contact introuvable" }) }
    if (!c.email) return { text: json({ erreur: "Ce contact n'a pas d'adresse e-mail" }) }
    summary = `Envoyer un e-mail à ${name(c)} (${c.email}) — objet : « ${txt(input.subject, 150)} »`
  } else if (kind === "send_whatsapp") {
    const c = await contactOf(ctx.orgId, txt(input.contact_id, 64))
    if (!c) return { text: json({ erreur: "Contact introuvable" }) }
    if (!c.phone) return { text: json({ erreur: "Ce contact n'a pas de numéro de téléphone" }) }
    summary = `Envoyer un message WhatsApp à ${name(c)} : « ${txt(input.text, 150)} »`
  } else if (kind === "create_deal") {
    const c = await contactOf(ctx.orgId, txt(input.contact_id, 64))
    if (!c) return { text: json({ erreur: "Contact introuvable" }) }
    const stage = txt(input.stage, 30)
    if (!DEAL_STAGES.includes(stage as DealStage)) return { text: json({ erreur: "Étape inconnue" }) }
    summary = `Créer l'opportunité « ${txt(input.name, 200) || `Opportunité — ${name(c)}`} » pour ${name(c)} à l'étape ${stage}`
  } else return { text: json({ erreur: "Action inconnue" }) }
  const id = newId()
  await db.insert(agentAction).values({ id, organizationId: ctx.orgId, source: "chat", chatId: ctx.chatId, kind, payload: input, summary })
  return { text: json({ action_id: id, statut: "proposée à l'utilisateur : en attente de sa confirmation. Ne dis pas qu'elle est faite." }), actionId: id }
}

/** Exécute une action confirmée par l'utilisateur. Renvoie une phrase de résultat (et un lien éventuel). */
export async function executeAction(orgId: string, actor: { id: string; name: string; currency: string }, a: typeof agentAction.$inferSelect): Promise<{ result: string; link?: string }> {
  const p = a.payload as In
  if (a.kind === "create_task") {
    const due = /^\d{4}-\d{2}-\d{2}$/.test(txt(p.due_date, 10)) ? new Date(`${txt(p.due_date, 10)}T09:00:00+01:00`) : null
    const contactId = txt(p.contact_id, 64)
    const c = contactId ? await contactOf(orgId, contactId) : undefined
    const type = ["Tâche", "Appel", "Rendez-vous"].includes(String(p.type)) ? String(p.type) : "Tâche"
    await db.insert(activity).values({ id: newId(), organizationId: orgId, type, title: txt(p.title, 200) || "Tâche", dueDate: due, contactId: c?.id ?? null, ownerId: actor.id })
    return { result: "Tâche créée", link: "/activities" }
  }
  if (a.kind === "add_note") {
    const c = await contactOf(orgId, txt(p.contact_id, 64))
    if (!c) throw new Error("Contact introuvable")
    await db.insert(contactNote).values({ id: newId(), organizationId: orgId, contactId: c.id, content: txt(p.text, 5000), authorId: actor.id, authorName: `${actor.name} (Agent)` })
    return { result: "Note ajoutée", link: `/contacts/${c.id}` }
  }
  if (a.kind === "create_contact") {
    const id = newId()
    await db.insert(contact).values({ id, organizationId: orgId, firstName: txt(p.first_name, 100) || "Contact", lastName: txt(p.last_name, 100), email: txt(p.email, 200).toLowerCase() || null, phone: txt(p.phone, 40) || null, status: "prospect", origin: "manual" })
    return { result: "Contact créé", link: `/contacts/${id}` }
  }
  if (a.kind === "move_deal") {
    const stage = txt(p.stage, 30) as DealStage
    if (!DEAL_STAGES.includes(stage)) throw new Error("Étape inconnue")
    const r = await db.update(deal).set({ stage, probability: STAGE_PROBABILITY[stage], updatedAt: new Date() }).where(and(eq(deal.id, txt(p.deal_id, 64)), eq(deal.organizationId, orgId))).returning({ id: deal.id })
    if (!r.length) throw new Error("Opportunité introuvable")
    if (stage === "Gagnée") await onDealWon(orgId, r[0]!.id)
    return { result: `Opportunité passée à l'étape ${stage}`, link: "/deals" }
  }
  if (a.kind === "quote_draft") {
    const c = await contactOf(orgId, txt(p.contact_id, 64))
    if (!c) throw new Error("Contact introuvable")
    const settings = await ensureSettings(orgId, actor.currency)
    const lines = (Array.isArray(p.lines) ? p.lines : []).slice(0, 50).map((l) => {
      const x = l as In
      return { description: txt(x.description, 300) || "Prestation", quantity: Math.max(0.001, Number(x.quantity) || 1), unitPrice: Math.max(0, Number(x.unit_price) || 0), taxRate: Number.isFinite(Number(x.tax_rate)) ? Number(x.tax_rate) : Number(settings.defaultTaxRate) }
    })
    if (!lines.length) throw new Error("Le devis n'a pas de ligne")
    const decimals = currencyDecimals(actor.currency)
    const totals = computeTotals(lines, Number(settings.stampAmount), decimals)
    const today = todayTunis()
    const id = await db.transaction(async (tx) => {
      const [counter] = await tx
        .update(billingSettings)
        .set({ quoteNextNumber: sql`${billingSettings.quoteNextNumber} + 1` })
        .where(eq(billingSettings.organizationId, orgId))
        .returning({ next: billingSettings.quoteNextNumber, prefix: billingSettings.quotePrefix })
      if (!counter) throw new Error("Réglages de facturation introuvables")
      const qid = newId()
      await tx.insert(quote).values({
        id: qid,
        organizationId: orgId,
        number: `${counter.prefix}-${today.slice(0, 4)}-${String(counter.next - 1).padStart(4, "0")}`,
        status: "draft",
        contactId: c.id,
        clientName: name(c),
        clientEmail: c.email,
        issueDate: today,
        validUntil: addDays(today, settings.quoteValidityDays),
        template: settings.defaultTemplate,
        currency: actor.currency,
        subtotal: String(totals.subtotal),
        taxTotal: String(totals.taxTotal),
        stamp: String(totals.stamp),
        total: String(totals.total),
        notes: txt(p.notes, 1000) || null,
        shareToken: newId().replace(/-/g, ""),
      })
      await tx.insert(quoteItem).values(lines.map((l, position) => ({ id: newId(), quoteId: qid, position, description: l.description, quantity: String(l.quantity), unitPrice: String(l.unitPrice), taxRate: String(l.taxRate) })))
      return qid
    })
    return { result: "Devis préparé en brouillon (à vérifier avant envoi)", link: `/billing/quotes/${id}` }
  }
  if (a.kind === "send_email") {
    const c = await contactOf(orgId, txt(p.contact_id, 64))
    if (!c?.email) throw new Error("Contact introuvable ou sans e-mail")
    const subject = txt(p.subject, 200) || "Message"
    const body = txt(p.body, 10_000)
    await sendOrgMail(orgId, { to: c.email, subject, text: body })
    const convId = await findOrCreateConversation(orgId, c.id, "E-mail", subject)
    await db.insert(message).values({ id: newId(), conversationId: convId, content: body, authorName: `${actor.name} (Agent)`, byAgent: true, delivery: "email", sentTo: c.email })
    return { result: `E-mail envoyé à ${c.email}`, link: `/contacts/${c.id}` }
  }
  if (a.kind === "send_whatsapp") {
    const c = await contactOf(orgId, txt(p.contact_id, 64))
    if (!c?.phone) throw new Error("Contact introuvable ou sans téléphone")
    const text = txt(p.text, 4000)
    const wamid = await sendWhatsAppText(orgId, c.phone, text)
    const convId = await findOrCreateConversation(orgId, c.id, "WhatsApp", `WhatsApp — ${name(c)}`)
    await db.insert(message).values({ id: newId(), conversationId: convId, content: text, authorName: `${actor.name} (Agent)`, byAgent: true, delivery: "whatsapp", sentTo: c.phone, externalId: wamid, deliveryStatus: "sent" })
    return { result: `Message WhatsApp envoyé à ${c.phone}`, link: `/contacts/${c.id}` }
  }
  if (a.kind === "create_deal") {
    const c = await contactOf(orgId, txt(p.contact_id, 64))
    if (!c) throw new Error("Contact introuvable")
    const stage = (DEAL_STAGES.includes(txt(p.stage, 30) as DealStage) ? txt(p.stage, 30) : "Qualification") as DealStage
    const id = newId()
    await db.insert(deal).values({ id, organizationId: orgId, name: txt(p.name, 200) || `Opportunité — ${name(c)}`, stage, probability: STAGE_PROBABILITY[stage], contactId: c.id, ownerId: actor.id })
    return { result: `Opportunité créée pour ${name(c)} à l'étape ${stage}`, link: "/deals" }
  }
  throw new Error("Action inconnue")
}

/** Retrouve la conversation ouverte la plus récente avec ce contact sur ce canal, ou en crée une. */
async function findOrCreateConversation(orgId: string, contactId: string, channel: string, subject: string) {
  const [existing] = await db
    .select({ id: conversation.id })
    .from(conversation)
    .where(and(eq(conversation.organizationId, orgId), eq(conversation.contactId, contactId), eq(conversation.channel, channel)))
    .orderBy(desc(conversation.updatedAt))
    .limit(1)
  if (existing) {
    await db.update(conversation).set({ status: "open", updatedAt: new Date() }).where(eq(conversation.id, existing.id))
    return existing.id
  }
  const id = newId()
  await db.insert(conversation).values({ id, organizationId: orgId, contactId, channel, subject: subject.slice(0, 200) })
  return id
}

