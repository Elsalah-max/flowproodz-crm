// Export des données d'un espace (CSV par table ou classeur Excel complet). Réservé au propriétaire.
import { and, asc, eq, inArray } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import {
  activity,
  company,
  contact,
  contactNote,
  conversation,
  deal,
  expense,
  invoice,
  invoiceItem,
  invoicePayment,
  member,
  message,
  user,
} from "@/db/schema"
import type { Cell, Sheet } from "./xlsx"

export const EXPORT_KINDS = ["contacts", "companies", "deals", "activities", "notes", "conversations", "invoices", "invoice_lines", "payments", "expenses"] as const
export type ExportKind = (typeof EXPORT_KINDS)[number]

type Lang = "fr" | "en"

const NAMES: Record<ExportKind, [string, string]> = {
  contacts: ["Contacts", "Contacts"],
  companies: ["Entreprises", "Companies"],
  deals: ["Opportunités", "Deals"],
  activities: ["Activités", "Activities"],
  notes: ["Notes", "Notes"],
  conversations: ["Messages", "Messages"],
  invoices: ["Factures", "Invoices"],
  invoice_lines: ["Lignes de factures", "Invoice lines"],
  payments: ["Paiements", "Payments"],
  expenses: ["Dépenses", "Expenses"],
}
export const exportName = (kind: ExportKind, lang: Lang) => NAMES[kind][lang === "en" ? 1 : 0]

const stamp = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Tunis", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
const dt = (d: Date | null | undefined) => (d ? stamp.format(d) : null)
const n = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v))
const H = (lang: Lang, fr: string[], en: string[]) => (lang === "en" ? en : fr)

async function memberNames(orgId: string) {
  const rows = await db.select({ id: user.id, name: user.name }).from(member).innerJoin(user, eq(user.id, member.userId)).where(eq(member.organizationId, orgId))
  const map = new Map(rows.map((r) => [r.id, r.name]))
  return (id: string | null) => (id ? (map.get(id) ?? null) : null)
}

export async function exportRows(orgId: string, kind: ExportKind, lang: Lang): Promise<Cell[][]> {
  const who = await memberNames(orgId)
  switch (kind) {
    case "contacts": {
      const rows = await db
        .select({ c: contact, companyName: company.name })
        .from(contact)
        .leftJoin(company, eq(company.id, contact.companyId))
        .where(eq(contact.organizationId, orgId))
        .orderBy(asc(contact.createdAt))
      // Les informations libres deviennent des colonnes (une par nom de champ).
      const extra = [...new Set(rows.flatMap((r) => Object.keys(r.c.customFields ?? {})))].sort()
      return [
        [
          ...H(lang, ["Prénom", "Nom", "E-mail", "Téléphone", "Pays", "Entreprise", "Statut", "Origine", "Campagne", "Étiquettes", "Site web", "LinkedIn", "Facebook", "Instagram", "TikTok", "Archivé", "Créé le"], ["First name", "Last name", "Email", "Phone", "Country", "Company", "Status", "Source", "Campaign", "Tags", "Website", "LinkedIn", "Facebook", "Instagram", "TikTok", "Archived", "Created"]),
          ...extra,
        ],
        ...rows.map(({ c, companyName }) => [
          c.firstName, c.lastName, c.email, c.phone, c.country, companyName, c.status, c.source, c.campaign, c.tags, c.website, c.linkedin, c.facebook, c.instagram, c.tiktok,
          c.archived ? "1" : "", dt(c.createdAt),
          ...extra.map((k) => c.customFields?.[k] ?? null),
        ]),
      ]
    }
    case "companies": {
      const rows = await db.select().from(company).where(eq(company.organizationId, orgId)).orderBy(asc(company.name))
      return [
        H(lang, ["Nom", "Site web", "E-mail", "Téléphone", "Adresse", "Archivée", "Créée le"], ["Name", "Website", "Email", "Phone", "Address", "Archived", "Created"]),
        ...rows.map((c) => [c.name, c.website, c.email, c.phone, c.address, c.archived ? "1" : "", dt(c.createdAt)]),
      ]
    }
    case "deals": {
      const rows = await db
        .select({ d: deal, companyName: company.name, first: contact.firstName, last: contact.lastName })
        .from(deal)
        .leftJoin(company, eq(company.id, deal.companyId))
        .leftJoin(contact, eq(contact.id, deal.contactId))
        .where(eq(deal.organizationId, orgId))
        .orderBy(asc(deal.createdAt))
      return [
        H(lang, ["Titre", "Montant", "Étape", "Probabilité (%)", "Source", "Entreprise", "Contact", "Responsable", "Clôture prévue", "Archivée", "Créée le", "Modifiée le"], ["Title", "Amount", "Stage", "Probability (%)", "Source", "Company", "Contact", "Owner", "Expected close", "Archived", "Created", "Updated"]),
        ...rows.map(({ d, companyName, first, last }) => [
          d.name, n(d.amount), d.stage, d.probability, d.source, companyName, first ? `${first} ${last ?? ""}`.trim() : null, who(d.ownerId),
          d.expectedCloseAt ? dt(d.expectedCloseAt)!.slice(0, 10) : null, d.archived ? "1" : "", dt(d.createdAt), dt(d.updatedAt),
        ]),
      ]
    }
    case "activities": {
      const rows = await db
        .select({ a: activity, first: contact.firstName, last: contact.lastName, dealName: deal.name })
        .from(activity)
        .leftJoin(contact, eq(contact.id, activity.contactId))
        .leftJoin(deal, eq(deal.id, activity.dealId))
        .where(eq(activity.organizationId, orgId))
        .orderBy(asc(activity.dueDate))
      return [
        H(lang, ["Type", "Titre", "Description", "Échéance", "Faite", "Faite le", "Faite par", "Responsable", "Contact", "Opportunité"], ["Type", "Title", "Description", "Due", "Done", "Completed", "Completed by", "Owner", "Contact", "Deal"]),
        ...rows.map(({ a, first, last, dealName }) => [
          a.type, a.title, a.description, dt(a.dueDate), a.done ? "1" : "", dt(a.completedAt), who(a.doneBy), who(a.ownerId), first ? `${first} ${last ?? ""}`.trim() : null, dealName,
        ]),
      ]
    }
    case "notes": {
      const rows = await db
        .select({ note: contactNote, first: contact.firstName, last: contact.lastName })
        .from(contactNote)
        .innerJoin(contact, eq(contact.id, contactNote.contactId))
        .where(eq(contactNote.organizationId, orgId))
        .orderBy(asc(contactNote.createdAt))
      return [
        H(lang, ["Contact", "Note", "Auteur", "Date"], ["Contact", "Note", "Author", "Date"]),
        ...rows.map(({ note, first, last }) => [`${first} ${last ?? ""}`.trim(), note.content, note.authorName, dt(note.createdAt)]),
      ]
    }
    case "conversations": {
      const convs = await db
        .select({ c: conversation, first: contact.firstName, last: contact.lastName })
        .from(conversation)
        .leftJoin(contact, eq(contact.id, conversation.contactId))
        .where(eq(conversation.organizationId, orgId))
      const byId = new Map(convs.map((x) => [x.c.id, x]))
      const msgs = convs.length
        ? await db.select().from(message).where(inArray(message.conversationId, convs.map((x) => x.c.id))).orderBy(asc(message.createdAt))
        : []
      return [
        H(lang, ["Conversation", "Canal", "Statut", "Contact", "De", "Client", "Message", "Date"], ["Conversation", "Channel", "Status", "Contact", "From", "Customer", "Message", "Date"]),
        ...msgs.map((m) => {
          const x = byId.get(m.conversationId)!
          return [x.c.subject, x.c.channel, x.c.status, x.first ? `${x.first} ${x.last ?? ""}`.trim() : null, m.authorName, m.fromCustomer ? "1" : "", m.content, dt(m.createdAt)]
        }),
      ]
    }
    case "invoices": {
      const rows = await db.select().from(invoice).where(eq(invoice.organizationId, orgId)).orderBy(asc(invoice.issueDate), asc(invoice.number))
      const paid = new Map<string, number>()
      if (rows.length) {
        for (const p of await db.select({ id: invoicePayment.invoiceId, amount: invoicePayment.amount }).from(invoicePayment).where(eq(invoicePayment.organizationId, orgId))) {
          paid.set(p.id, (paid.get(p.id) ?? 0) + Number(p.amount))
        }
      }
      return [
        H(lang, ["Numéro", "Statut", "Client", "Matricule client", "E-mail client", "Date", "Échéance", "Devise", "Total HT", "TVA", "Timbre", "Total TTC", "Retenue à la source", "Net à payer", "Certificat de retenue", "Payé", "Reste à payer", "Relances"], ["Number", "Status", "Client", "Client tax ID", "Client email", "Date", "Due", "Currency", "Subtotal", "Tax", "Stamp", "Total", "Withholding tax", "Net to pay", "Withholding certificate", "Paid", "Balance", "Reminders"]),
        ...rows.map((i) => {
          const p = Math.round((paid.get(i.id) ?? 0) * 1000) / 1000
          return [i.number, i.status, i.clientName, i.clientTaxId, i.clientEmail, i.issueDate, i.dueDate, i.currency, n(i.subtotal), n(i.taxTotal), n(i.stamp), n(i.total), n(i.withholding), Math.round((Number(i.total) - Number(i.withholding)) * 1000) / 1000, i.withholdingCertDate ? [i.withholdingCertRef, i.withholdingCertDate].filter(Boolean).join(" — ") : "", p, Math.round((Number(i.total) - Number(i.withholding) - p) * 1000) / 1000, i.reminderCount]
        }),
      ]
    }
    case "invoice_lines": {
      const rows = await db
        .select({ number: invoice.number, it: invoiceItem })
        .from(invoiceItem)
        .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
        .where(eq(invoice.organizationId, orgId))
        .orderBy(asc(invoice.number), asc(invoiceItem.position))
      return [
        H(lang, ["Facture", "Désignation", "Quantité", "Prix unitaire HT", "TVA (%)", "Total HT"], ["Invoice", "Description", "Quantity", "Unit price", "Tax (%)", "Line total"]),
        ...rows.map(({ number, it }) => [number, it.description, n(it.quantity), n(it.unitPrice), n(it.taxRate), Math.round(Number(it.quantity) * Number(it.unitPrice) * 1000) / 1000]),
      ]
    }
    case "payments": {
      const inv = alias(invoice, "inv")
      const rows = await db
        .select({ p: invoicePayment, number: inv.number, client: inv.clientName, currency: inv.currency })
        .from(invoicePayment)
        .innerJoin(inv, eq(inv.id, invoicePayment.invoiceId))
        .where(and(eq(invoicePayment.organizationId, orgId)))
        .orderBy(asc(invoicePayment.paidAt))
      return [
        H(lang, ["Date", "Facture", "Client", "Montant", "Devise", "Moyen", "Référence"], ["Date", "Invoice", "Client", "Amount", "Currency", "Method", "Reference"]),
        ...rows.map(({ p, number, client, currency }) => [p.paidAt, number, client, n(p.amount), currency, p.method, p.reference]),
      ]
    }
    case "expenses": {
      const rows = await db.select().from(expense).where(eq(expense.organizationId, orgId)).orderBy(asc(expense.spentAt))
      return [
        H(lang, ["Date", "Catégorie", "Libellé", "Montant", "Fournisseur", "Notes", "Saisie par"], ["Date", "Category", "Label", "Amount", "Supplier", "Notes", "Entered by"]),
        ...rows.map((e) => [e.spentAt, e.category, e.label, n(e.amount), e.supplier, e.notes, who(e.createdBy)]),
      ]
    }
  }
}

export async function exportWorkbook(orgId: string, lang: Lang): Promise<Sheet[]> {
  const sheets: Sheet[] = []
  for (const kind of EXPORT_KINDS) sheets.push({ name: exportName(kind, lang), rows: await exportRows(orgId, kind, lang) })
  return sheets
}
