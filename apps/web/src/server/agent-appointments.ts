import { and, eq, gt, gte, inArray, lte, notInArray } from "drizzle-orm"
import { db } from "@/db"
import { activity, agentAction, agentChat, agentProfile, contact, conversation, deal, member, message, organization } from "@/db/schema"
import { MODE_LABEL, apptConfigFrom, computeSlots, fromSlotId, isBookable, slotLabel, visioLink } from "@/lib/appointments"
import type { ApptConfig, ApptMode } from "@/lib/appointments"
import { busyAsStarts, createGoogleEvent, googleBusy } from "./gcal"
import { sendOrgMail } from "./mailer"
import { sendWhatsAppText, whatsappConnection } from "./meta-messaging"
import { newId } from "./util"

// RENDEZ-VOUS PRIS PAR L'AGENT : les créneaux libres sont calculés par le LOGICIEL depuis l'agenda ; le client choisit ; le propriétaire valide (OUI sur WhatsApp) ;
// le rendez-vous est alors créé dans l'agenda du CRM et la confirmation (date, mode, lien visio, adresse) part au client. Le modèle ne confirme jamais lui-même.

const ownerChatId = (orgId: string) => `wa-owner-${orgId}`
const nameOf = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim()
const HORIZON_DAYS = 10

async function loadConfig(orgId: string): Promise<ApptConfig | null> {
  const [p] = await db.select({ answers: agentProfile.answers }).from(agentProfile).where(eq(agentProfile.organizationId, orgId)).limit(1)
  return apptConfigFrom(p?.answers ?? {})
}

/** Débuts des rendez-vous déjà pris (agenda du CRM, Google Agenda si connecté) ou en attente de validation : ces créneaux ne sont jamais reproposés. */
async function busyStarts(orgId: string, from: Date, to: Date, durationMin = 30): Promise<{ start: Date }[]> {
  const acts = await db.select({ d: activity.dueDate }).from(activity).where(and(eq(activity.organizationId, orgId), eq(activity.type, "Rendez-vous"), eq(activity.done, false), gte(activity.dueDate, new Date(from.getTime() - 4 * 3_600_000)), lte(activity.dueDate, to)))
  const pend = await db.select({ payload: agentAction.payload }).from(agentAction).where(and(eq(agentAction.organizationId, orgId), eq(agentAction.kind, "appointment_book"), eq(agentAction.status, "pending")))
  const out: { start: Date }[] = acts.filter((a) => a.d).map((a) => ({ start: a.d as Date }))
  for (const p of pend) {
    const t = Date.parse(String((p.payload as { start_iso?: string }).start_iso ?? ""))
    if (!Number.isNaN(t)) out.push({ start: new Date(t) })
  }
  // Google Agenda : chaque plage occupée exclut tous les créneaux qui la chevauchent.
  out.push(...busyAsStarts(await googleBusy(orgId, from, to), durationMin))
  return out
}

/** Bloc donné à l'Agent : créneaux libres (identifiants à recopier tels quels) et règles. Chaîne vide si le propriétaire n'a pas renseigné ses horaires. */
export async function availabilityBlock(orgId: string, now = new Date()): Promise<string> {
  const cfg = await loadConfig(orgId)
  if (!cfg) return ""
  const busy = await busyStarts(orgId, now, new Date(now.getTime() + HORIZON_DAYS * 86_400_000), cfg.durationMin)
  const slots = computeSlots({ hours: cfg.hours, durationMin: cfg.durationMin, busy, now, horizonDays: HORIZON_DAYS, count: 4 })
  const modes = cfg.modes.map((m) => `${m}${m === "sur_place" && cfg.address ? ` (adresse : ${cfg.address})` : ""}`).join(", ")
  const L = ["", "", "=== RENDEZ-VOUS ===", "<creneaux_disponibles>"]
  if (slots.length) {
    L.push(`Créneaux libres de ${cfg.durationMin} minutes (heure de Tunis) :`, ...slots.map((s) => `- ${s.id} : ${s.label}`))
  } else L.push("Aucun créneau libre dans les prochains jours.")
  L.push(`Modes possibles : ${modes}`, "</creneaux_disponibles>")
  L.push(
    "- Quand le client veut un rendez-vous (visite, appel, présentation, visio), propose-lui 2 ou 3 créneaux de la liste ci-dessus, avec leur date lisible, et demande le mode s'il y en a plusieurs. Tu ne proposes JAMAIS un autre créneau que ceux de la liste.",
    "- Quand le client a choisi un créneau ET un mode, remplis appointment_request (slot = l'identifiant exact, mode, ready = true) et dis-lui que tu réserves ce créneau et que tu lui envoies la confirmation dès que ton responsable l'a validé. Tu ne confirmes JAMAIS un rendez-vous toi-même.",
    "- S'il n'y a plus de créneau libre, ou si le client veut un autre horaire, dis que tu vérifies avec ton responsable (ask_owner). Sinon appointment_request reste vide (slot = \"\", ready = false).",
  )
  return L.join("\n")
}

const toMode = (raw: unknown): ApptMode | null => {
  const t = String(raw ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  if (/visio|meet|video|en ligne/.test(t)) return "visio"
  if (/tel|appel|phone/.test(t)) return "telephone"
  if (/sur[_ ]place|bureau|agence|physique/.test(t)) return "sur_place"
  return null
}

export type AppointmentRequest = { slot?: unknown; mode?: unknown; ready?: unknown } | null | undefined
export type PrepareApptResult = { status: "proposed" | "skipped" | "invalid" | "error"; reason?: string; label?: string; actionId?: string }

/** Le client a choisi : le LOGICIEL vérifie que le créneau est toujours libre et dans les horaires, enregistre une action en attente et prévient le propriétaire. Rien n'est réservé ni envoyé. */
export async function prepareAppointment(orgId: string, convId: string, contactId: string | null, request: AppointmentRequest, notify: (text: string) => Promise<void>): Promise<PrepareApptResult> {
  if (!request || request.ready !== true || !contactId) return { status: "skipped" }
  const cfg = await loadConfig(orgId)
  if (!cfg) return { status: "skipped", reason: "aucun horaire de rendez-vous renseigné" }
  const start = fromSlotId(String(request.slot ?? ""))
  const mode = toMode(request.mode)
  if (!start) return { status: "invalid", reason: "créneau inconnu" }
  if (!mode || !cfg.modes.includes(mode)) return { status: "invalid", reason: `mode non proposé (${cfg.modes.join(", ")})` }
  const now = new Date()
  const busy = await busyStarts(orgId, now, new Date(now.getTime() + (HORIZON_DAYS + 5) * 86_400_000), cfg.durationMin)
  if (!isBookable(start, { hours: cfg.hours, durationMin: cfg.durationMin, busy, now })) return { status: "invalid", reason: "créneau non disponible" }

  const [c] = await db.select({ id: contact.id, firstName: contact.firstName, lastName: contact.lastName }).from(contact).where(and(eq(contact.id, contactId), eq(contact.organizationId, orgId))).limit(1)
  const [conv] = await db.select({ id: conversation.id }).from(conversation).where(and(eq(conversation.id, convId), eq(conversation.organizationId, orgId), eq(conversation.contactId, contactId))).limit(1)
  const [owner] = await db.select({ userId: member.userId }).from(member).where(and(eq(member.organizationId, orgId), eq(member.role, "owner"))).limit(1)
  if (!c || !conv || !owner) return { status: "error", reason: "contact, conversation ou propriétaire introuvable" }

  const chatId = ownerChatId(orgId)
  await db.insert(agentChat).values({ id: chatId, organizationId: orgId, userId: owner.userId, title: "WhatsApp" }).onConflictDoNothing()
  const pending = await db.select().from(agentAction).where(and(eq(agentAction.organizationId, orgId), eq(agentAction.conversationId, convId), eq(agentAction.kind, "appointment_book"), eq(agentAction.status, "pending"), gt(agentAction.createdAt, new Date(Date.now() - 12 * 3_600_000))))
  const same = pending.find((x) => (x.payload as { start_iso?: string }).start_iso === start.toISOString() && (x.payload as { mode?: string }).mode === mode)
  if (same) return { status: "skipped", reason: "déjà proposé", label: slotLabel(start), actionId: same.id }
  if (pending.length) await db.update(agentAction).set({ status: "cancelled", decidedAt: new Date() }).where(inArray(agentAction.id, pending.map((x) => x.id)))

  const label = slotLabel(start)
  const payload = { contact_id: c.id, conversation_id: conv.id, start_iso: start.toISOString(), duration_min: cfg.durationMin, mode }
  const id = newId()
  await db.insert(agentAction).values({ id, organizationId: orgId, source: "inbox", conversationId: conv.id, chatId, kind: "appointment_book", payload, summary: `Rendez-vous avec ${nameOf(c)} : ${label} (${MODE_LABEL[mode]})` })
  await notify(`📅 Rendez-vous demandé par ${nameOf(c)} : ${label} (heure de Tunis), ${cfg.durationMin} min, en ${MODE_LABEL[mode]}.\nRéponds OUI pour le confirmer (la confirmation part au client) ou NON pour annuler.`)
  return { status: "proposed", label, actionId: id }
}

/** Exécute l'action « appointment_book » confirmée par le propriétaire : rendez-vous créé dans l'agenda, confirmation envoyée au client. */
export async function executeAppointmentBook(orgId: string, actor: { id: string; name: string }, p: Record<string, unknown>): Promise<{ result: string; link?: string }> {
  const cfg = await loadConfig(orgId)
  if (!cfg) throw new Error("Les horaires de rendez-vous ne sont plus renseignés (Agent → Former → Entreprise).")
  const [c] = await db.select().from(contact).where(and(eq(contact.id, String(p.contact_id ?? "")), eq(contact.organizationId, orgId))).limit(1)
  if (!c) throw new Error("Contact introuvable")
  const start = new Date(String(p.start_iso ?? ""))
  const mode = toMode(p.mode)
  if (Number.isNaN(start.getTime()) || !mode) throw new Error("Rendez-vous invalide")
  const now = new Date()
  const busy = await busyStarts(orgId, now, new Date(start.getTime() + 86_400_000), cfg.durationMin)
  // Le créneau doit être encore libre au moment du OUI (un autre rendez-vous a pu être pris entre-temps) ; le délai de prévenance n'est plus exigé.
  if (!isBookable(start, { hours: cfg.hours, durationMin: cfg.durationMin, busy, now, leadMin: 0 })) throw new Error("Ce créneau n'est plus libre (déjà pris ou passé) : proposez un autre horaire au client.")
  const [org] = await db.select({ name: organization.name, slug: organization.slug }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [conv] = await db.select({ id: conversation.id }).from(conversation).where(and(eq(conversation.id, String(p.conversation_id ?? "")), eq(conversation.organizationId, orgId), eq(conversation.contactId, c.id))).limit(1)

  const label = slotLabel(start)
  const aid = newId()
  // Google Agenda connecté : l'événement y est créé (vrai lien Google Meet en visio, invitation au client s'il a un e-mail).
  // Une panne de Google ne bloque jamais le rendez-vous : il est créé dans le CRM avec le lien visio habituel et le propriétaire est prévenu.
  let gEvent: Awaited<ReturnType<typeof createGoogleEvent>> = null
  let gWarning = ""
  try {
    gEvent = await createGoogleEvent(orgId, {
      summary: `Rendez-vous ${MODE_LABEL[mode]} — ${nameOf(c)}`,
      description: `Rendez-vous pris par l'Agent de ${org?.name ?? "l'entreprise"} et validé par le propriétaire.${c.phone ? `\nTéléphone du client : ${c.phone}` : ""}`,
      start,
      durationMin: cfg.durationMin,
      meet: mode === "visio",
      location: mode === "sur_place" ? cfg.address : null,
      attendeeEmail: c.email,
    })
  } catch (e) {
    gWarning = ` Google Agenda n'a pas pu enregistrer le rendez-vous (${e instanceof Error ? e.message.slice(0, 100) : "erreur"}) : il est bien dans l'agenda du CRM.`
  }
  const visio = gEvent?.meetLink ?? visioLink(cfg, org?.slug ?? org?.name ?? "rdv", aid)
  const where = mode === "visio" ? `Visio : ${visio}` : mode === "sur_place" ? `Sur place : ${cfg.address ?? "adresse à confirmer"}` : `Téléphone : nous appelons le ${c.phone ?? "numéro du client"}`
  const [open] = await db.select({ id: deal.id }).from(deal).where(and(eq(deal.organizationId, orgId), eq(deal.contactId, c.id), eq(deal.archived, false), notInArray(deal.stage, ["Gagnée", "Perdue"]))).limit(1)
  await db.insert(activity).values({ id: aid, organizationId: orgId, type: "Rendez-vous", title: `Rendez-vous ${MODE_LABEL[mode]} — ${nameOf(c)}`, description: `${where}\nDurée : ${cfg.durationMin} min. Pris par l'Agent.${gEvent?.htmlLink ? `\nGoogle Agenda : ${gEvent.htmlLink}` : ""}`, dueDate: start, googleEventId: gEvent?.id ?? null, contactId: c.id, dealId: open?.id ?? null, ownerId: actor.id })

  const text = `Bonjour ${c.firstName}, votre rendez-vous est confirmé : ${label} (heure de Tunis), ${cfg.durationMin} minutes, ${mode === "visio" ? `en visio. Lien : ${visio}` : mode === "sur_place" ? `sur place : ${cfg.address ?? "nous vous confirmons l'adresse"}.` : "par téléphone : nous vous appelons à ce moment-là."} À très bientôt !`
  let warning = ""
  try {
    let via: "whatsapp" | "email"
    let wamid: string | null = null
    if (c.phone && (await whatsappConnection(orgId))) {
      wamid = await sendWhatsAppText(orgId, c.phone, text)
      via = "whatsapp"
    } else if (c.email) {
      await sendOrgMail(orgId, { to: c.email, subject: `Rendez-vous confirmé — ${label}`, text: `${text}\n\nCordialement` })
      via = "email"
    } else throw new Error("ce contact n'a ni WhatsApp ni e-mail")
    if (conv) await db.insert(message).values({ id: newId(), conversationId: conv.id, content: text, authorName: `${actor.name} (Agent)`, byAgent: true, delivery: via, sentTo: via === "whatsapp" ? c.phone : c.email, externalId: wamid, deliveryStatus: wamid ? "sent" : null })
  } catch (e) {
    warning = ` Mais la confirmation n'a pas pu être envoyée au client (${e instanceof Error ? e.message.slice(0, 120) : "erreur"}) : prévenez-le à la main.`
  }
  return { result: `Rendez-vous ${MODE_LABEL[mode]} créé dans l'agenda${gEvent ? " (et dans Google Agenda)" : ""} avec ${nameOf(c)} : ${label}.${warning || " La confirmation est partie chez le client."}${gWarning}`, link: "/calendar" }
}
