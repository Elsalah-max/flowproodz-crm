import { and, desc, eq, like } from "drizzle-orm"
import { sql } from "drizzle-orm"
import { db } from "@/db"
import { contact, contactNote, deal, quote } from "@/db/schema"
import { OPT_OUT_PREFIX, formatFacts } from "./contact-facts-core"
import type { ContactFacts } from "./contact-facts-core"

// Lecture seule des faits datés d'un contact, toujours limitée à l'espace de l'entreprise.
// Dates lues en secondes depuis l'époque (UTC) : aucune dérive de fuseau selon le serveur.

type Row = { first_msg: number | null; last_in: number | null; last_out: number | null; prev_in: number | null; n_in: number; n_out: number }
type CallRow = { n: number; last_at: number | null; last_title: string | null }
const toDate = (s: number | null | undefined) => (s === null || s === undefined ? null : new Date(Number(s) * 1000))
const STAGE_RANK = ["Prospect", "Qualification", "Proposition", "Négociation"]

export async function collectContactFacts(orgId: string, contactId: string): Promise<ContactFacts | null> {
  const [c] = await db.select({ createdAt: contact.createdAt }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  if (!c) return null

  const msg = await db.execute(sql`
    with msgs as (
      select m.created_at, m.from_customer
      from message m join conversation v on v.id = m.conversation_id
      where v.organization_id = ${orgId} and v.contact_id = ${contactId} and (m.from_customer or m.delivery is not null)
    ), agg as (
      select
        (select min(created_at) from msgs) as first_msg,
        (select max(created_at) from msgs where from_customer) as last_in,
        (select max(created_at) from msgs where not from_customer) as last_out,
        (select created_at from msgs where from_customer order by created_at desc offset 1 limit 1) as prev_in,
        (select count(*) from msgs where from_customer)::int as n_in,
        (select count(*) from msgs where not from_customer)::int as n_out
    )
    select extract(epoch from (first_msg at time zone 'UTC'))::float8 as first_msg,
           extract(epoch from (last_in at time zone 'UTC'))::float8 as last_in,
           extract(epoch from (last_out at time zone 'UTC'))::float8 as last_out,
           extract(epoch from (prev_in at time zone 'UTC'))::float8 as prev_in,
           n_in, n_out
    from agg`)
  const m = (msg.rows[0] ?? { first_msg: null, last_in: null, last_out: null, prev_in: null, n_in: 0, n_out: 0 }) as Row

  const calls = await db.execute(sql`
    select count(*)::int as n,
      extract(epoch from (max(coalesce(a.completed_at, a.due_date, a.updated_at)) at time zone 'UTC'))::float8 as last_at,
      (select a2.title from activity a2 where a2.organization_id = ${orgId} and a2.contact_id = ${contactId} and a2.type = 'Appel' and a2.done
         order by coalesce(a2.completed_at, a2.due_date, a2.updated_at) desc limit 1) as last_title
    from activity a where a.organization_id = ${orgId} and a.contact_id = ${contactId} and a.type = 'Appel' and a.done`)
  const k = (calls.rows[0] ?? { n: 0, last_at: null, last_title: null }) as CallRow

  const quotes = await db
    .select({ number: quote.number, status: quote.status, issueDate: quote.issueDate, total: quote.total, currency: quote.currency })
    .from(quote)
    .where(and(eq(quote.organizationId, orgId), eq(quote.contactId, contactId)))
    .orderBy(desc(quote.issueDate))
    .limit(3)
  const deals = await db.select({ name: deal.name, stage: deal.stage }).from(deal).where(and(eq(deal.organizationId, orgId), eq(deal.contactId, contactId), eq(deal.archived, false)))
  const open = deals.filter((d) => STAGE_RANK.includes(d.stage)).sort((a, b) => STAGE_RANK.indexOf(b.stage) - STAGE_RANK.indexOf(a.stage))[0]
  const [optOut] = await db
    .select({ at: contactNote.createdAt })
    .from(contactNote)
    .where(and(eq(contactNote.organizationId, orgId), eq(contactNote.contactId, contactId), like(contactNote.content, `${OPT_OUT_PREFIX}%`)))
    .orderBy(desc(contactNote.createdAt))
    .limit(1)

  // Photos et documents de la bibliothèque déjà envoyés à ce contact (colonne message.media, migration 047).
  const sentMedia = await db.execute(sql`
    select e->>'code' as code, e->>'title' as title, extract(epoch from (m.created_at at time zone 'UTC'))::float8 as at
    from message m join conversation v on v.id = m.conversation_id, jsonb_array_elements(m.media) e
    where v.organization_id = ${orgId} and v.contact_id = ${contactId} and m.media is not null and jsonb_typeof(m.media) = 'array'
    order by m.created_at desc limit 5`)

  const lastIn = toDate(m.last_in)
  const lastOut = toDate(m.last_out)
  const lastCall = toDate(k.last_at)
  // Interaction précédente = la plus récente AVANT le dernier message du client (message précédent du client, réponse de l'équipe, appel).
  const candidates = [toDate(m.prev_in), lastOut && lastIn && lastOut < lastIn ? lastOut : null, lastCall && lastIn && lastCall < lastIn ? lastCall : null]
  const previousInteractionAt = candidates.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null)

  return {
    createdAt: c.createdAt,
    firstMessageAt: toDate(m.first_msg),
    lastInAt: lastIn,
    lastOutAt: lastOut,
    previousInteractionAt,
    messagesIn: Number(m.n_in),
    messagesOut: Number(m.n_out),
    callsDone: Number(k.n),
    lastCallAt: lastCall,
    lastCallTitle: k.last_title,
    quotes: quotes.map((q) => ({ number: q.number, status: q.status, issueDate: q.issueDate, total: String(q.total), currency: q.currency })),
    openDealStage: open?.stage ?? null,
    openDealName: open?.name ?? null,
    wonDeals: deals.filter((d) => d.stage === "Gagnée").length,
    lostDeals: deals.filter((d) => d.stage === "Perdue").length,
    optOutAt: optOut?.at ?? null,
    mediaSent: (sentMedia.rows as { code: string; title: string; at: number }[]).map((r) => ({ code: r.code, title: r.title, at: new Date(Number(r.at) * 1000) })),
  }
}

/** Bloc <faits_dates> prêt à être donné à l'Agent ; chaîne vide si le contact n'existe pas dans cet espace. */
export async function factsBlock(orgId: string, contactId: string, mode: "inbox" | "overview", now = new Date()): Promise<string> {
  const f = await collectContactFacts(orgId, contactId)
  return f ? formatFacts(f, now, mode) : ""
}
