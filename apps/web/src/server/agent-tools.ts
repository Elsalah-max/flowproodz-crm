import { and, asc, desc, eq, ilike, lt, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  activity,
  agentAction,
  billingSettings,
  company,
  contact,
  contactCampaign,
  contactDocument,
  contactNote,
  conversation,
  deal,
  expense,
  invoice,
  invoicePayment,
  member,
  message,
  quote,
  quoteItem,
  user,
} from "@/db/schema"
import { addDays, computeTotals, currencyDecimals, netToPay, roundTo } from "@/lib/invoice-math"
import { addDays as addSubDays, todayTunis } from "@/lib/subscription"
import { onDealWon } from "./automations-core"
import { collectAgentDigest } from "./agent-digest"
import { formatAgentDigest } from "./agent-digest-core"
import { ensureSettings } from "./billing-core"
import { contactFile } from "./contact-file"
import { duplicateIds } from "./contact-match"
import { gaConnection, gaReport } from "./ganalytics"
import { googleAdsReport } from "./google-ads-stats-run"
import { metaAdsReport } from "./meta-ads-run"
import { reviewProspects } from "./prospect-review"
import { factsBlock } from "./contact-facts"
import { executeAppointmentBook } from "./agent-appointments"
import { executeQuoteSend } from "./grid-quote"
import { publicBaseUrl, sendOrgMail } from "./mailer"
import { sendWhatsAppText, whatsappConnection } from "./meta-messaging"
import { DEAL_STAGES, STAGE_PROBABILITY, newId } from "./util"
import type { DealStage } from "./util"
import type { ToolDef } from "./agent-llm"

// Outils de l'Agent dans la discussion : lecture du CRM, et actions proposées (exécutées après confirmation).

export type ToolCtx = { orgId: string; userId: string; userName: string; currency: string; chatId: string }

const s = (props: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties: props, required })
const str = (description: string) => ({ type: "string", description })

export const CHAT_TOOLS: ToolDef[] = [
  {
    name: "crm_overview",
    description:
      "Chiffres EXACTS et en temps réel de tout le CRM : nombre total de prospects, de clients actifs, de contacts inactifs, d'entreprises, d'opportunités (ouvertes, gagnées, perdues), de devis (brouillons, envoyés, acceptés, refusés), de tâches (à faire, en retard), de conversations ouvertes, et nouveaux prospects (7 derniers jours et ce mois-ci). À utiliser TOUJOURS quand on demande « combien j'ai de prospects / clients / deals / devis / acheteurs / refusés ».",
    inputSchema: s({}),
  },
  { name: "search_contacts", description: "Cherche des contacts (nom, e-mail, téléphone, entreprise). Sans texte : les plus récents.", inputSchema: s({ query: str("Texte à chercher"), status: { type: "string", enum: ["prospect", "actif", "inactif"] } }) },
  { name: "get_contact", description: "Fiche complète d'un contact : coordonnées, notes, opportunités, tâches, factures, devis, derniers messages.", inputSchema: s({ contact_id: str("Identifiant du contact") }, ["contact_id"]) },
  { name: "search_deals", description: "Opportunités de vente (pipeline), filtrables par étape ou texte.", inputSchema: s({ query: str("Texte à chercher"), stage: { type: "string", enum: [...DEAL_STAGES] } }) },
  { name: "list_tasks", description: "Tâches et rendez-vous : en retard, aujourd'hui ou à venir.", inputSchema: s({ when: { type: "string", enum: ["overdue", "today", "upcoming"] } }, ["when"]) },
  { name: "billing_overview", description: "Chiffres de facturation : facturé et encaissé ce mois et cette année, reste à encaisser, factures en retard (liste).", inputSchema: s({}) },
  { name: "list_open_conversations", description: "Conversations ouvertes de l'Inbox avec le dernier message.", inputSchema: s({}) },
  { name: "stale_prospects", description: "Prospects sans activité (tâche, note ou message) depuis N jours.", inputSchema: s({ days: { type: "integer", minimum: 1, maximum: 365 } }, ["days"]) },
  {
    name: "analyze_prospects",
    description:
      "ANALYSE tous les prospects du CRM et choisit ceux à travailler en premier, comme le ferait un commercial : pour chacun, appels déjà faits, messages envoyés et reçus, dernière réponse, devis, opportunité, notes. Classe en chaud / tiède / froid / jamais contacté, écarte ceux déjà appelés ou contactés depuis moins de 2 jours sans réponse, et renvoie le nombre demandé avec leur dossier. À utiliser à chaque fois qu'on te demande des prospects à appeler ou à relancer, « qui contacter », les prospects froids ou chauds, ceux jamais contactés, quel que soit le nombre demandé. Jamais search_contacts pour ça (il ne donne que les plus récents, sans historique). Ne prends JAMAIS les premiers de la liste.",
    inputSchema: s({
      count: { type: "integer", minimum: 1, maximum: 5, description: "Combien de prospects (défaut 3)" },
      focus: { type: "string", enum: ["tous", "chauds", "tiedes", "froids", "jamais_contactes"], description: "tous = les plus prometteurs d'abord (chauds, puis jamais contactés, puis tièdes, puis froids)" },
    }),
  },
  {
    name: "ads_report",
    description:
      "LECTURE SEULE (ne lance ni ne modifie jamais de campagne) : rapport et analyse des campagnes publicitaires Meta Ads (Facebook/Instagram) et Google Ads croisées avec le CRM (budget dépensé, clics, prospects entrés dans le CRM, coût par prospect, ventes gagnées et montant encaissé par campagne).",
    inputSchema: s({
      period: { type: "string", enum: ["last_7d", "this_month", "last_30d", "last_90d"], description: "Période analysée (défaut : last_30d)" },
    }),
  },
  {
    name: "website_analytics_report",
    description:
      "LECTURE SEULE : rapport des visiteurs du site web (Google Analytics 4 : visiteurs actifs, sessions, pages vues, durée moyenne, pages les plus visitées, tendance quotidienne) + liste nominative des prospects du CRM venus du site web sur la période.",
    inputSchema: s({
      period: { type: "string", enum: ["last_7d", "this_month", "last_30d", "last_90d"], description: "Période analysée (défaut : last_7d)" },
    }),
  },
  {
    name: "financial_results_report",
    description:
      "LECTURE SEULE (réservé au propriétaire) : rapport financier complet — facturé, encaissé, dépenses du mois et de l'année (par catégorie), résultat net (encaissé - dépenses), factures en retard, pipeline en cours et devis en attente.",
    inputSchema: s({}),
  },
  {
    name: "get_morning_digest",
    description: "Génère immédiatement le rapport quotidien complet de l'entreprise (briefing du matin).",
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
    name: "propose_create_and_send_quote",
    description:
      "PROPOSE de créer ET D'ENVOYER directement un devis officiel (avec calcul automatique HT + TVA + timbre et lien d'acceptation en ligne) au contact par WhatsApp et/ou e-mail après confirmation OUI de l'utilisateur, et fait avancer l'opportunité à « Proposition ».",
    inputSchema: s(
      {
        contact_id: str("Contact destinataire"),
        lines: { type: "array", items: s({ description: str("Prestation / offre"), quantity: { type: "number" }, unit_price: { type: "number", description: "Prix unitaire HT" }, tax_rate: { type: "number", description: "TVA en % (facultatif)" } }, ["description", "quantity", "unit_price"]) },
        channel: { type: "string", enum: ["auto", "whatsapp", "email"], description: "Canal d'envoi (auto = WhatsApp si disponible, sinon e-mail)" },
        notes: str("Remarque sur le devis (facultatif)"),
      },
      ["contact_id", "lines"],
    ),
  },
  {
    name: "propose_send_existing_quote",
    description:
      "PROPOSE d'envoyer au client un devis DÉJÀ créé dans le CRM (brouillon ou déjà envoyé) avec son lien d'acceptation en ligne, par WhatsApp ou e-mail, après confirmation OUI.",
    inputSchema: s(
      {
        quote_number_or_id: str("Numéro du devis (ex. DEV-2026-0004) ou identifiant"),
        channel: { type: "string", enum: ["auto", "whatsapp", "email"], description: "Canal d'envoi (auto par défaut)" },
      },
      ["quote_number_or_id"],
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
    case "crm_overview": {
      const cnt = sql<number>`count(*)::int`
      const today = todayTunis()
      const monthStart = new Date(`${today.slice(0, 8)}01T00:00:00+01:00`)
      const weekAgo = new Date(Date.now() - 7 * 86_400_000)
      const [
        contactStats,
        [{ n: new7d } = { n: 0 }],
        [{ n: newMonth } = { n: 0 }],
        [{ n: companies } = { n: 0 }],
        dealStats,
        quoteStats,
        [{ n: openTasks } = { n: 0 }],
        [{ n: overdueTasks } = { n: 0 }],
        [{ n: openConvs } = { n: 0 }],
      ] = await Promise.all([
        db.select({ status: contact.status, n: cnt }).from(contact).where(and(eq(contact.organizationId, orgId), eq(contact.archived, false))).groupBy(contact.status),
        db.select({ n: cnt }).from(contact).where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), eq(contact.status, "prospect"), sql`${contact.createdAt} >= ${weekAgo}`)),
        db.select({ n: cnt }).from(contact).where(and(eq(contact.organizationId, orgId), eq(contact.archived, false), eq(contact.status, "prospect"), sql`${contact.createdAt} >= ${monthStart}`)),
        db.select({ n: cnt }).from(company).where(and(eq(company.organizationId, orgId), eq(company.archived, false))),
        db.select({ stage: deal.stage, n: cnt, total: sql<string>`coalesce(sum(${deal.amount}), 0)` }).from(deal).where(and(eq(deal.organizationId, orgId), eq(deal.archived, false))).groupBy(deal.stage),
        db.select({ status: quote.status, n: cnt, total: sql<string>`coalesce(sum(${quote.total}), 0)` }).from(quote).where(eq(quote.organizationId, orgId)).groupBy(quote.status),
        db.select({ n: cnt }).from(activity).where(and(eq(activity.organizationId, orgId), eq(activity.done, false))),
        db.select({ n: cnt }).from(activity).where(and(eq(activity.organizationId, orgId), eq(activity.done, false), lt(activity.dueDate, new Date()))),
        db.select({ n: cnt }).from(conversation).where(and(eq(conversation.organizationId, orgId), eq(conversation.status, "open"))),
      ])
      const cBy = Object.fromEntries(contactStats.map((r) => [r.status, r.n]))
      const qBy = Object.fromEntries(quoteStats.map((r) => [r.status, { nombre: r.n, montant: Number(r.total) }]))
      const dealsWon = dealStats.find((d) => d.stage === "Gagnée")
      const dealsLost = dealStats.find((d) => d.stage === "Perdue")
      const dealsOpen = dealStats.filter((d) => d.stage !== "Gagnée" && d.stage !== "Perdue")
      return {
        text: json({
          monnaie: ctx.currency,
          contacts: {
            total: contactStats.reduce((total, r) => total + r.n, 0),
            prospects: cBy.prospect ?? 0,
            clients_actifs: cBy.actif ?? 0,
            inactifs: cBy.inactif ?? 0,
            nouveaux_prospects_7_jours: new7d,
            nouveaux_prospects_ce_mois: newMonth,
          },
          entreprises: companies,
          opportunites: {
            en_cours: dealsOpen.reduce((total, d) => total + d.n, 0),
            montant_en_cours: dealsOpen.reduce((total, d) => total + Number(d.total), 0),
            gagnees_acheteurs: dealsWon?.n ?? 0,
            montant_gagne: Number(dealsWon?.total ?? 0),
            perdues_refusees: dealsLost?.n ?? 0,
            detail_par_etape: dealStats.map((d) => ({ etape: d.stage, nombre: d.n, montant: Number(d.total) })),
          },
          devis: {
            brouillons: qBy.draft?.nombre ?? 0,
            envoyes_en_attente: qBy.sent?.nombre ?? 0,
            acceptes: qBy.accepted?.nombre ?? 0,
            montant_accepte: qBy.accepted?.montant ?? 0,
            refuses: qBy.declined?.nombre ?? 0,
          },
          taches: { a_faire: openTasks, en_retard: overdueTasks },
          conversations_ouvertes: openConvs,
        }),
      }
    }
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
      // Notes, opportunités, tâches, devis et derniers messages : lecture partagée avec l'Agent Inbox (contact-file.ts).
      const [file, invoices, campaigns, documents, owner] = await Promise.all([
        contactFile(orgId, c.id, { notes: 8, deals: 10, tasks: 8, quotes: 8, messages: 8 }),
        db.select({ number: invoice.number, status: invoice.status, total: invoice.total, issueDate: invoice.issueDate }).from(invoice).where(eq(invoice.contactId, c.id)).orderBy(desc(invoice.issueDate)).limit(8),
        db
          .select({ name: contactCampaign.name, platform: contactCampaign.platform, budget: contactCampaign.budget, status: contactCampaign.status, startDate: contactCampaign.startDate, endDate: contactCampaign.endDate, results: contactCampaign.results })
          .from(contactCampaign)
          .where(eq(contactCampaign.contactId, c.id))
          .orderBy(desc(contactCampaign.startDate))
          .limit(15),
        db.select({ name: contactDocument.name, textContent: contactDocument.textContent }).from(contactDocument).where(eq(contactDocument.contactId, c.id)).limit(15),
        c.ownerId ? db.select({ name: user.name }).from(user).where(eq(user.id, c.ownerId)).limit(1) : Promise.resolve([]),
      ])
      const { notes, deals, tasks, quotes } = file
      const msgs = file.messages
      // Faits datés exacts (appels passés, derniers échanges, devis, refus) : l'Agent n'a pas à les deviner.
      const faits = await factsBlock(orgId, c.id, "overview")
      return {
        text: json({
          id: c.id,
          nom: name(c),
          email: c.email,
          telephone: c.phone,
          statut: c.status,
          faits_dates: faits,
          source: c.source,
          responsable: owner[0]?.name ?? null,
          client_depuis: c.clientSince,
          notes: notes.map((n) => `${n.at.toISOString().slice(0, 10)} : ${n.content.slice(0, 400)}`),
          opportunites: deals,
          taches: tasks.map((t) => ({ ...t, due: t.due?.toISOString().slice(0, 10) ?? null })),
          factures: invoices,
          devis: quotes.map((q) => ({ number: q.number, status: q.status, total: q.total })),
          campagnes: campaigns,
          documents: documents.map((d) => (d.textContent ? `${d.name} : ${d.textContent.slice(0, 1500)}` : d.name)),
          derniers_messages: msgs.map((m) => `${m.at.toISOString().slice(0, 16)} ${m.fromCustomer ? "client" : "équipe"} : ${m.content.slice(0, 300)}`),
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
    case "analyze_prospects": {
      const focusIn = typeof input.focus === "string" ? input.focus : "tous"
      const focus = (["tous", "chauds", "tiedes", "froids", "jamais_contactes"] as const).find((f) => f === focusIn) ?? "tous"
      const count = Number.isFinite(Number(input.count)) ? Number(input.count) : 3
      return { text: json(await reviewProspects(orgId, { count, focus })) }
    }
    case "ads_report": {
      if (!(await isOwnerUser(orgId, ctx.userId))) return { text: json({ erreur: "Rapport publicitaire réservé au propriétaire de l'espace." }) }
      const pIn = typeof input.period === "string" ? input.period : "last_30d"
      const period = (["last_7d", "this_month", "last_30d", "last_90d"] as const).find((x) => x === pIn) ?? "last_30d"
      const [meta, google] = await Promise.all([metaAdsReport(orgId, period, ctx.currency), googleAdsReport(orgId, period, ctx.currency)])
      return {
        text: json({
          mode: "lecture_seule_analyse",
          periode: period,
          meta_ads: meta,
          google_ads: google,
          aide: !meta.connected && !google.connected ? "Aucun compte Meta Ads ni Google Ads n'est encore connecté dans Intégrations." : undefined,
        }),
      }
    }
    case "website_analytics_report": {
      if (!(await isOwnerUser(orgId, ctx.userId))) return { text: json({ erreur: "Statistiques du site réservées au propriétaire de l'espace." }) }
      const pIn = typeof input.period === "string" ? input.period : "last_7d"
      const period = (["last_7d", "this_month", "last_30d", "last_90d"] as const).find((x) => x === pIn) ?? "last_7d"
      const today = todayTunis()
      const since = period === "this_month" ? `${today.slice(0, 8)}01` : addSubDays(today, period === "last_7d" ? -7 : period === "last_30d" ? -30 : -90)
      const until = today
      const [gaConn, ga, webLeads] = await Promise.all([
        gaConnection(orgId),
        gaReport(orgId, since, until),
        db
          .select({ firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone, source: contact.source, campaign: contact.campaign, createdAt: contact.createdAt })
          .from(contact)
          .where(and(eq(contact.organizationId, orgId), sql`${contact.createdAt} >= ${new Date(`${since}T00:00:00+01:00`)}`, or(ilike(contact.source, "%site%"), ilike(contact.source, "%web%"), ilike(contact.source, "%form%"), eq(contact.origin, "api"))))
          .orderBy(desc(contact.createdAt))
          .limit(20),
      ])
      return {
        text: json({
          periode: { du: since, au: until },
          google_analytics_connecte: !!gaConn,
          propriete_ga4: gaConn?.propertyName ?? null,
          trafic_site: ga
            ? {
                visiteurs_actifs: ga.totals.users,
                sessions: ga.totals.sessions,
                pages_vues: ga.totals.pageViews,
                duree_moyenne_secondes: ga.totals.avgDurationSec,
                pages_les_plus_vues: ga.topPages,
                tendance_par_jour: ga.trend.slice(-14),
              }
            : null,
          prospects_identifies_venus_du_site: webLeads.map((l) => ({
            nom: name(l),
            email: l.email,
            telephone: l.phone,
            source: l.source,
            campagne: l.campaign,
            date: l.createdAt.toISOString().slice(0, 10),
          })),
          note: !gaConn ? "Connectez Google Analytics (GA4) dans Intégrations pour voir aussi le nombre total de visiteurs anonymes et les pages vues." : undefined,
        }),
      }
    }
    case "financial_results_report": {
      if (!(await isOwnerUser(orgId, ctx.userId))) return { text: json({ erreur: "Résultats financiers réservés au propriétaire de l'espace." }) }
      const today = todayTunis()
      const month = today.slice(0, 7)
      const year = today.slice(0, 4)
      const decimals = currencyDecimals(ctx.currency)
      const sum = (xs: number[]) => roundTo(xs.reduce((a, b) => a + b, 0), decimals)
      const [invs, pays, exps, openDeals, sentQuotes] = await Promise.all([
        db.select().from(invoice).where(and(eq(invoice.organizationId, orgId), eq(invoice.status, "sent"))),
        db.select({ invoiceId: invoicePayment.invoiceId, amount: invoicePayment.amount, paidAt: invoicePayment.paidAt }).from(invoicePayment).where(eq(invoicePayment.organizationId, orgId)),
        db.select({ category: expense.category, amount: expense.amount, spentAt: expense.spentAt }).from(expense).where(eq(expense.organizationId, orgId)),
        db.select({ stage: deal.stage, amount: deal.amount, probability: deal.probability }).from(deal).where(and(eq(deal.organizationId, orgId), sql`${deal.stage} not in ('Gagnée', 'Perdue')`)),
        db.select({ total: quote.total }).from(quote).where(and(eq(quote.organizationId, orgId), eq(quote.status, "sent"))),
      ])
      const paidByInv = new Map<string, number>()
      for (const p of pays) paidByInv.set(p.invoiceId, (paidByInv.get(p.invoiceId) ?? 0) + Number(p.amount))
      const openInvs = invs.map((i) => ({ i, balance: roundTo(netToPay(Number(i.total), Number(i.withholding), decimals) - (paidByInv.get(i.id) ?? 0), decimals) })).filter((x) => x.balance > 0)
      const cashedMonth = sum(pays.filter((p) => p.paidAt.startsWith(month)).map((p) => Number(p.amount)))
      const cashedYear = sum(pays.filter((p) => p.paidAt.startsWith(year)).map((p) => Number(p.amount)))
      const expMonthRows = exps.filter((e) => e.spentAt.startsWith(month))
      const expMonth = sum(expMonthRows.map((e) => Number(e.amount)))
      const expYear = sum(exps.filter((e) => e.spentAt.startsWith(year)).map((e) => Number(e.amount)))
      const byCat: Record<string, number> = {}
      for (const e of expMonthRows) byCat[e.category] = roundTo((byCat[e.category] ?? 0) + Number(e.amount), decimals)
      return {
        text: json({
          monnaie: ctx.currency,
          ce_mois: {
            facture: sum(invs.filter((i) => i.issueDate.startsWith(month)).map((i) => Number(i.total))),
            encaisse: cashedMonth,
            depenses: expMonth,
            resultat_net_encaisse_moins_depenses: roundTo(cashedMonth - expMonth, decimals),
            depenses_par_categorie: byCat,
          },
          cette_annee: {
            facture: sum(invs.filter((i) => i.issueDate.startsWith(year)).map((i) => Number(i.total))),
            encaisse: cashedYear,
            depenses: expYear,
            resultat_net: roundTo(cashedYear - expYear, decimals),
          },
          reste_a_encaisser: sum(openInvs.map((x) => x.balance)),
          factures_en_retard: openInvs.filter((x) => x.i.dueDate < today).slice(0, 10).map((x) => ({ numero: x.i.number, client: x.i.clientName, echeance: x.i.dueDate, reste: x.balance })),
          pipeline_ouvert: {
            opportunites: openDeals.length,
            total_brut: sum(openDeals.map((d) => Number(d.amount))),
            total_pondere: sum(openDeals.map((d) => (Number(d.amount) * Number(d.probability)) / 100)),
          },
          devis_envoyes_en_attente: {
            nombre: sentQuotes.length,
            montant_total: sum(sentQuotes.map((q) => Number(q.total))),
          },
        }),
      }
    }
    case "get_morning_digest": {
      const digest = await collectAgentDigest(orgId, todayTunis())
      return { text: formatAgentDigest(digest) }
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
  } else if (kind === "create_and_send_quote") {
    const c = await contactOf(ctx.orgId, txt(input.contact_id, 64))
    if (!c) return { text: json({ erreur: "Contact introuvable" }) }
    if (!c.phone && !c.email) return { text: json({ erreur: "Ce contact n'a ni numéro de téléphone ni e-mail pour recevoir le devis." }) }
    const rawLines = Array.isArray(input.lines) ? input.lines : []
    if (!rawLines.length) return { text: json({ erreur: "Le devis doit avoir au moins une ligne" }) }
    const settings = await ensureSettings(ctx.orgId, ctx.currency)
    const calcLines = rawLines.slice(0, 50).map((l) => {
      const x = l as In
      return {
        description: txt(x.description, 300) || "Prestation",
        quantity: Math.max(0.001, Number(x.quantity) || 1),
        unitPrice: Math.max(0, Number(x.unit_price) || 0),
        taxRate: Number.isFinite(Number(x.tax_rate)) ? Number(x.tax_rate) : Number(settings.defaultTaxRate),
      }
    })
    const totals = computeTotals(calcLines, Number(settings.stampAmount), currencyDecimals(ctx.currency))
    summary = `Créer et ENVOYER un devis de ${totals.total} ${ctx.currency} TTC à ${name(c)} (${calcLines.length} ligne${calcLines.length > 1 ? "s" : ""})`
  } else if (kind === "send_existing_quote") {
    const ref = txt(input.quote_number_or_id, 64)
    const [q] = await db
      .select({ id: quote.id, number: quote.number, total: quote.total, contactId: quote.contactId, clientName: quote.clientName })
      .from(quote)
      .where(and(eq(quote.organizationId, ctx.orgId), or(eq(quote.id, ref), ilike(quote.number, ref))!))
      .limit(1)
    if (!q) return { text: json({ erreur: `Devis « ${ref} » introuvable` }) }
    summary = `Envoyer le devis ${q.number} (${q.total} ${ctx.currency} TTC) à ${q.clientName}`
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
  // Devis calculé depuis la grille de prix, confirmé par le propriétaire : création, envoi au client, opportunité « Proposition ».
  if (a.kind === "quote_send") return executeQuoteSend(orgId, actor, p)
  // Rendez-vous pris par l'Agent, confirmé par le propriétaire : agenda + confirmation au client.
  if (a.kind === "appointment_book") return executeAppointmentBook(orgId, actor, p)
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
    const email = txt(p.email, 200).toLowerCase() || null
    const phone = txt(p.phone, 40) || null
    // Pas de 2e fiche pour le même e-mail ou numéro : on renvoie vers la fiche existante.
    const [dupId] = email || phone ? await duplicateIds(orgId, { email, phone }) : []
    if (dupId) return { result: "Contact déjà présent : fiche existante", link: `/contacts/${dupId}` }
    const id = newId()
    await db.insert(contact).values({ id, organizationId: orgId, firstName: txt(p.first_name, 100) || "Contact", lastName: txt(p.last_name, 100), email, phone, status: "prospect", origin: "manual" })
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
  if (a.kind === "create_and_send_quote") {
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
        shareToken,
      })
      await tx.insert(quoteItem).values(lines.map((l, position) => ({ id: newId(), quoteId: qid, position, description: l.description, quantity: String(l.quantity), unitPrice: String(l.unitPrice), taxRate: String(l.taxRate) })))
      return { id: qid, number: qnumber, token: shareToken }
    })
    const sentVia = await deliverQuoteToContact(orgId, actor, c, { id, number, shareToken: token, total: totals.total }, txt(p.channel, 20))
    await advanceContactDealToProposal(orgId, actor.id, c, number, totals.total)
    return { result: `Devis ${number} (${totals.total} ${actor.currency} TTC) créé et envoyé à ${name(c)} par ${sentVia}.`, link: `/billing/quotes/${id}` }
  }
  if (a.kind === "send_existing_quote") {
    const ref = txt(p.quote_number_or_id, 64)
    const [q] = await db
      .select()
      .from(quote)
      .where(and(eq(quote.organizationId, orgId), or(eq(quote.id, ref), ilike(quote.number, ref))!))
      .limit(1)
    if (!q) throw new Error(`Devis « ${ref} » introuvable`)
    if (!q.contactId) throw new Error(`Le devis ${q.number} n'est rattaché à aucune fiche contact.`)
    const c = await contactOf(orgId, q.contactId)
    if (!c) throw new Error("Contact du devis introuvable")
    const shareToken = q.shareToken || newId().replace(/-/g, "")
    if (!q.shareToken) await db.update(quote).set({ shareToken }).where(eq(quote.id, q.id))
    const sentVia = await deliverQuoteToContact(orgId, actor, c, { id: q.id, number: q.number, shareToken, total: Number(q.total) }, txt(p.channel, 20))
    await advanceContactDealToProposal(orgId, actor.id, c, q.number, Number(q.total))
    return { result: `Devis ${q.number} envoyé à ${name(c)} par ${sentVia}.`, link: `/billing/quotes/${q.id}` }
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

async function isOwnerUser(orgId: string, userId: string): Promise<boolean> {
  const [m] = await db.select({ role: member.role }).from(member).where(and(eq(member.organizationId, orgId), eq(member.userId, userId))).limit(1)
  return m?.role === "owner"
}

function safePublicBase() {
  try {
    return publicBaseUrl()
  } catch {
    return (process.env.BETTER_AUTH_URL ?? "https://flowproodz.com").replace(/\/$/, "")
  }
}

async function deliverQuoteToContact(
  orgId: string,
  actor: { id: string; name: string; currency: string },
  c: typeof contact.$inferSelect,
  q: { id: string; number: string; shareToken: string; total: number },
  preferredChannel: string,
): Promise<"WhatsApp" | "e-mail"> {
  const link = `${safePublicBase()}/q/${q.shareToken}`
  const text = `Bonjour ${c.firstName}, voici votre devis ${q.number} (${q.total} ${actor.currency} TTC). Vous pouvez le consulter et l'accepter en ligne en un clic : ${link}`
  const waOk = Boolean(c.phone && (await whatsappConnection(orgId)))
  const wantWa = preferredChannel === "whatsapp" || (preferredChannel !== "email" && waOk)
  if (wantWa && c.phone && waOk) {
    const wamid = await sendWhatsAppText(orgId, c.phone, text)
    await db.update(quote).set({ status: "sent", updatedAt: new Date() }).where(eq(quote.id, q.id))
    const convId = await findOrCreateConversation(orgId, c.id, "WhatsApp", `WhatsApp — ${name(c)}`)
    await db.insert(message).values({ id: newId(), conversationId: convId, content: text, authorName: `${actor.name} (Agent)`, byAgent: true, delivery: "whatsapp", sentTo: c.phone, externalId: wamid, deliveryStatus: "sent" })
    return "WhatsApp"
  }
  if (c.email) {
    await sendOrgMail(orgId, { to: c.email, subject: `Devis ${q.number}`, text: `${text}\n\nCordialement` })
    await db.update(quote).set({ status: "sent", emailedAt: new Date(), updatedAt: new Date() }).where(eq(quote.id, q.id))
    const convId = await findOrCreateConversation(orgId, c.id, "E-mail", `Devis ${q.number}`)
    await db.insert(message).values({ id: newId(), conversationId: convId, content: text, authorName: `${actor.name} (Agent)`, byAgent: true, delivery: "email", sentTo: c.email })
    return "e-mail"
  }
  throw new Error(`Le devis ${q.number} est prêt en brouillon, mais ${name(c)} n'a ni WhatsApp actif ni adresse e-mail.`)
}

async function advanceContactDealToProposal(orgId: string, actorId: string, c: typeof contact.$inferSelect, quoteNumber: string, total: number) {
  const [open] = await db
    .select({ id: deal.id })
    .from(deal)
    .where(and(eq(deal.organizationId, orgId), eq(deal.contactId, c.id), sql`${deal.stage} not in ('Gagnée', 'Perdue')`))
    .orderBy(desc(deal.updatedAt))
    .limit(1)
  if (open) {
    await db.update(deal).set({ stage: "Proposition", probability: STAGE_PROBABILITY["Proposition"], amount: String(total), updatedAt: new Date() }).where(eq(deal.id, open.id))
  } else {
    await db.insert(deal).values({
      id: newId(),
      organizationId: orgId,
      name: `Devis ${quoteNumber} — ${name(c)}`.slice(0, 200),
      amount: String(total),
      stage: "Proposition",
      probability: STAGE_PROBABILITY["Proposition"],
      contactId: c.id,
      ownerId: actorId,
    })
  }
}

