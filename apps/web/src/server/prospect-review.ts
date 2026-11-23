import { sql } from "drizzle-orm"
import { db } from "@/db"
import { contactFile } from "./contact-file"
import { formatDossier } from "./contact-file-format"
import { LEVEL_LABEL, selectProspects } from "./prospect-review-core"
import type { Focus, ProspectFacts } from "./prospect-review-core"

// Analyse des prospects d'un espace : lecture seule, limitée à l'espace. Appelée par l'outil analyze_prospects de l'Agent interne.

type Row = {
  id: string
  first_name: string
  last_name: string
  phone: string | null
  email: string | null
  source: string | null
  created: number
  notes: number
  docs: number
  campaigns: number
  msg_out: number
  msg_in: number
  last_out: number | null
  last_in: number | null
  calls: number
  last_call: number | null
  open_tasks: number
  overdue: number
  deal_rank: number | null
  quotes_sent: number
}

const DEAL_BY_RANK = ["", "Prospect", "Qualification", "Proposition", "Négociation"]
// Dates lues en secondes depuis l'époque (interprétées en UTC, comme elles sont enregistrées) : aucune dérive de fuseau selon le serveur.
const epoch = (col: string) => sql.raw(`extract(epoch from (${col} at time zone 'UTC'))::float8`)
const toDate = (s: number | null) => (s === null || s === undefined ? null : new Date(Number(s) * 1000))

/** Les faits de TOUS les prospects actifs de l'espace, en une seule requête (pas d'appel par prospect). */
export async function collectProspectFacts(orgId: string): Promise<ProspectFacts[]> {
  const res = await db.execute(sql`
    with msg as (
      select v.contact_id,
        count(*) filter (where m.from_customer)::int as msg_in,
        count(*) filter (where not m.from_customer and m.delivery is not null)::int as msg_out,
        max(m.created_at) filter (where m.from_customer) as last_in,
        max(m.created_at) filter (where not m.from_customer and m.delivery is not null) as last_out
      from conversation v join message m on m.conversation_id = v.id
      where v.organization_id = ${orgId} and v.contact_id is not null
      group by v.contact_id
    ), act as (
      select a.contact_id,
        count(*) filter (where a.type = 'Appel' and a.done)::int as calls,
        max(coalesce(a.completed_at, a.due_date, a.updated_at)) filter (where a.type = 'Appel' and a.done) as last_call,
        count(*) filter (where not a.done and a.type <> 'Note')::int as open_tasks,
        count(*) filter (where not a.done and a.type <> 'Note' and a.due_date < now())::int as overdue
      from activity a where a.organization_id = ${orgId} and a.contact_id is not null group by a.contact_id
    ), nt as (select contact_id, count(*)::int as n from contact_note where organization_id = ${orgId} group by contact_id),
    dc as (select contact_id, count(*)::int as n from contact_document where organization_id = ${orgId} group by contact_id),
    cp as (select contact_id, count(*)::int as n from contact_campaign where organization_id = ${orgId} group by contact_id),
    dl as (
      select contact_id, max(case stage when 'Négociation' then 4 when 'Proposition' then 3 when 'Qualification' then 2 when 'Prospect' then 1 end) as rank
      from deal where organization_id = ${orgId} and archived = false and stage not in ('Gagnée', 'Perdue') and contact_id is not null group by contact_id
    ), q as (select contact_id, count(*)::int as n from quote where organization_id = ${orgId} and status = 'sent' and contact_id is not null group by contact_id)
    select c.id, c.first_name, c.last_name, c.phone, c.email, c.source,
      ${epoch("c.created_at")} as created,
      coalesce(nt.n, 0) as notes, coalesce(dc.n, 0) as docs, coalesce(cp.n, 0) as campaigns,
      coalesce(msg.msg_out, 0) as msg_out, coalesce(msg.msg_in, 0) as msg_in,
      ${epoch("msg.last_out")} as last_out, ${epoch("msg.last_in")} as last_in,
      coalesce(act.calls, 0) as calls, ${epoch("act.last_call")} as last_call,
      coalesce(act.open_tasks, 0) as open_tasks, coalesce(act.overdue, 0) as overdue,
      dl.rank as deal_rank, coalesce(q.n, 0) as quotes_sent
    from contact c
      left join msg on msg.contact_id = c.id left join act on act.contact_id = c.id
      left join nt on nt.contact_id = c.id left join dc on dc.contact_id = c.id left join cp on cp.contact_id = c.id
      left join dl on dl.contact_id = c.id left join q on q.contact_id = c.id
    where c.organization_id = ${orgId} and c.archived = false and c.status = 'prospect'`)
  return (res.rows as Row[]).map((r) => ({
    id: r.id,
    name: `${r.first_name} ${r.last_name}`.trim() || "Sans nom",
    phone: r.phone,
    email: r.email,
    source: r.source,
    createdAt: toDate(r.created) ?? new Date(),
    notes: Number(r.notes),
    docs: Number(r.docs),
    campaigns: Number(r.campaigns),
    messagesOut: Number(r.msg_out),
    messagesIn: Number(r.msg_in),
    lastOutAt: toDate(r.last_out),
    lastInAt: toDate(r.last_in),
    callsDone: Number(r.calls),
    lastCallAt: toDate(r.last_call),
    openTasks: Number(r.open_tasks),
    overdueTasks: Number(r.overdue),
    openDealStage: r.deal_rank ? (DEAL_BY_RANK[Number(r.deal_rank)] ?? null) : null,
    quotesSent: Number(r.quotes_sent),
  }))
}

const CONSIGNE =
  "Pour CHAQUE prospect de la sélection, écris : son niveau, POURQUOI le contacter maintenant (appuie-toi uniquement sur les faits et le dossier ci-dessous, cite des éléments précis : dates, ce qu'il a dit, ce qui a déjà été fait), et COMMENT (l'appeler, lui écrire sur WhatsApp ou lui envoyer un e-mail, selon ce qui a déjà été fait et ses coordonnées). N'invente rien. Si le dossier est pauvre, dis-le. Ne propose aucun autre prospect que ceux de la sélection. Ne rédige un message complet que si on te le demande (propose_send_…)."

/** Ce que l'outil renvoie à l'Agent : classement, faits et dossier de chaque prospect choisi. Jamais « les premiers de la liste ». */
export async function reviewProspects(orgId: string, o: { count?: number; focus?: Focus; now?: Date } = {}) {
  const facts = await collectProspectFacts(orgId)
  if (!facts.length) return { info: "Aucun prospect dans le CRM pour l'instant." }
  const sel = selectProspects(facts, o)
  const analysed = { prospects_analyses: sel.total, chauds: sel.counts.chaud, tiedes: sel.counts.tiede, froids: sel.counts.froid, jamais_contactes: sel.counts.jamais, ecartes_car_travailles_depuis_moins_de_2_jours: sel.skippedRecent }
  if (!sel.picks.length) {
    return { analyse: analysed, info: "Aucun prospect ne correspond (ou tous ont déjà été appelés ou contactés très récemment sans réponse). Dis-le clairement, sans en proposer d'autres au hasard." }
  }
  const selection = await Promise.all(
    sel.picks.map(async (a) => {
      const file = await contactFile(orgId, a.facts.id, { notes: 6, deals: 3, tasks: 5, quotes: 3, messages: 8, openDealsOnly: true, openTasksOnly: true, skipInternalNotes: true })
      return {
        id: a.facts.id,
        nom: a.facts.name,
        telephone: a.facts.phone,
        email: a.facts.email,
        niveau: LEVEL_LABEL[a.level],
        faits: a.signals,
        dossier: formatDossier(file),
      }
    }),
  )
  return {
    analyse: analysed,
    selection,
    suivants: sel.others.map((a) => ({ id: a.facts.id, nom: a.facts.name, niveau: LEVEL_LABEL[a.level] })),
    consigne: CONSIGNE,
  }
}
