// Espaces de démonstration : un espace complet et fictif par visiteur, effacé automatiquement après 24 h.
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  activity,
  billingSettings,
  company,
  contact,
  contactNote,
  conversation,
  deal,
  expense,
  invoice,
  invoiceItem,
  invoicePayment,
  invoiceRecurrence,
  agentProfile,
  member,
  message,
  organization,
  quote,
  quoteItem,
  user,
} from "@/db/schema"
import { addDays, computeTotals, withholdingAmount } from "@/lib/invoice-math"
import { todayTunis } from "@/lib/subscription"
import { STAGE_PROBABILITY, newId } from "./util"
import type { DealStage } from "./util"

export const DEMO_DOMAIN = "demo.flowproodz.invalid"
export const DEMO_HOURS = 24
/** Au plus N démos créées par heure sur toute la plateforme (protection contre les abus). */
const MAX_PER_HOUR = 60

export async function demoQuotaReached() {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(organization)
    .where(and(eq(organization.isDemo, true), gt(organization.createdAt, sql`now() - interval '1 hour'`)))
  return (row?.n ?? 0) >= MAX_PER_HOUR
}

const DAY = 86_400_000
const ago = (days: number, hour = 10, minute = 0) => {
  const d = new Date(Date.now() - days * DAY)
  d.setUTCHours(hour - 1, minute, 0, 0) // heure de Tunis (UTC+1)
  return d
}

/** Remplit l'espace de démonstration. `ownerId` est le compte du visiteur (propriétaire). */
export async function seedDemo(orgId: string, ownerId: string) {
  const suffix = orgId.slice(0, 8)
  const today = todayTunis()
  const year = today.slice(0, 4)

  // Deux collègues fictifs (sans mot de passe : ils ne peuvent pas se connecter) pour les rapports d'équipe.
  const karim = newId()
  const ines = newId()
  await db.insert(user).values([
    { id: karim, name: "Karim Trabelsi", email: `karim-${suffix}@${DEMO_DOMAIN}`, emailVerified: true, dailyDigest: false },
    { id: ines, name: "Ines Gharbi", email: `ines-${suffix}@${DEMO_DOMAIN}`, emailVerified: true, dailyDigest: false },
  ])
  await db.insert(member).values([
    { id: newId(), organizationId: orgId, userId: karim, role: "member" },
    { id: newId(), organizationId: orgId, userId: ines, role: "member" },
  ])
  const team = [ownerId, karim, ines]

  const companies = [
    { name: "Pâtisserie Les Délices", website: "lesdelices.tn", phone: "+216 74 210 300", address: "Route de Tunis, Sfax" },
    { name: "Clinique El Amen", website: "clinique-elamen.tn", phone: "+216 71 800 120", address: "Les Berges du Lac, Tunis" },
    { name: "Hôtel Sidi Bou", website: "hotelsidibou.tn", phone: "+216 71 740 555", address: "Sidi Bou Saïd" },
    { name: "Auto-école Najah", website: null, phone: "+216 73 225 410", address: "Avenue Habib Bourguiba, Sousse" },
    { name: "BioFarm Tunisie", website: "biofarm.tn", phone: "+216 72 500 900", address: "Zone industrielle, Bizerte" },
    { name: "Studio Yoga Carthage", website: "yogacarthage.tn", phone: "+216 98 300 221", address: "Carthage Byrsa" },
  ].map((c, i) => ({ id: newId(), organizationId: orgId, ...c, email: c.website ? `contact@${c.website}` : null, createdAt: ago(80 - i * 6) }))
  await db.insert(company).values(companies)
  const co = (i: number) => companies[i]!.id

  type C = [first: string, last: string, status: string, source: string, companyIdx: number | null, daysAgo: number, campaign?: string]
  const people: C[] = [
    ["Amira", "Ben Salah", "actif", "Recommandation", 0, 75],
    ["Mehdi", "Jaziri", "actif", "Google Ads", 1, 62, "Clinique — recherche"],
    ["Leila", "Mansour", "actif", "Site web", 2, 55],
    ["Youssef", "Hammami", "prospect", "Facebook", 3, 20, "Promo rentrée"],
    ["Nadia", "Bouazizi", "actif", "LinkedIn", 4, 48],
    ["Sami", "Chaabane", "prospect", "Instagram", 5, 12, "Reels yoga"],
    ["Rania", "Ferchichi", "prospect", "Facebook", null, 9, "Promo rentrée"],
    ["Hichem", "Khelifi", "inactif", "Site web", null, 70],
    ["Olfa", "Mejri", "prospect", "WhatsApp", null, 6],
    ["Anis", "Belhadj", "actif", "Recommandation", 1, 40],
    ["Sonia", "Gharsalli", "prospect", "Google Ads", null, 3, "Site vitrine"],
    ["Walid", "Dridi", "prospect", "TikTok", null, 2, "Vidéo avant/après"],
    ["Mariem", "Sassi", "prospect", "Instagram", null, 0.3, "Reels yoga"],
    ["Fares", "Ayari", "prospect", "Facebook", null, 0.5, "Promo rentrée"],
    ["Ines", "Kooli", "prospect", "Site web", null, 0.2],
    ["Bilel", "Toumi", "actif", "Recommandation", 2, 30],
  ]
  const contacts = people.map(([firstName, lastName, status, source, ci, days, campaign], i) => ({
    id: newId(),
    organizationId: orgId,
    firstName,
    lastName,
    email: `${firstName.toLowerCase()}.${lastName.toLowerCase().replace(/\s+/g, "")}@example.com`,
    phone: `+216 ${20 + (i % 8) * 3} ${String(100 + i * 37).slice(0, 3)} ${String(400 + i * 53).slice(0, 3)}`,
    country: "TN",
    status,
    source,
    campaign: campaign ?? null,
    companyId: ci === null ? null : co(ci),
    customFields: (i === 3 ? { Budget: "3 000 TND", Besoin: "Site + réservation en ligne" } : i === 5 ? { Besoin: "Page Instagram + planning des cours" } : null) as Record<string, string> | null,
    createdAt: new Date(Date.now() - days * DAY),
    updatedAt: new Date(Date.now() - days * DAY),
  }))
  await db.insert(contact).values(contacts)
  const ct = (i: number) => contacts[i]!.id

  type D = [name: string, amount: number, stage: DealStage, source: string, contactIdx: number, companyIdx: number | null, owner: number, createdDaysAgo: number, closedDaysAgo: number | null]
  const deals: D[] = [
    ["Site e-commerce Les Délices", 9800, "Gagnée", "Recommandation", 0, 0, 0, 70, 50],
    ["Campagne Google Ads clinique", 4500, "Gagnée", "Entrant", 1, 1, 1, 60, 35],
    ["Refonte site Hôtel Sidi Bou", 14500, "Gagnée", "Entrant", 2, 2, 0, 52, 8],
    ["Réseaux sociaux BioFarm (6 mois)", 7200, "Gagnée", "Sortant", 4, 4, 2, 45, 3],
    ["Application de réservation hôtel", 18000, "Négociation", "Entrant", 15, 2, 0, 25, null],
    ["Site vitrine auto-école", 3200, "Proposition", "Entrant", 3, 3, 1, 18, null],
    ["Identité visuelle Studio Yoga", 2400, "Qualification", "Entrant", 5, 5, 2, 11, null],
    ["Maintenance annuelle clinique", 3600, "Proposition", "Recommandation", 9, 1, 1, 15, null],
    ["Boutique en ligne Rania", 5500, "Prospect", "Entrant", 6, null, 2, 8, null],
    ["Shooting photo produits BioFarm", 1900, "Perdue", "Sortant", 4, 4, 2, 40, 20],
    ["Site Hichem Consulting", 2800, "Perdue", "Entrant", 7, null, 1, 65, 45],
    ["Publicité TikTok Walid", 1500, "Prospect", "Entrant", 11, null, 0, 2, null],
  ]
  const dealRows = deals.map(([name, amount, stage, source, ci, coi, owner, created, closed]) => ({
    id: newId(),
    organizationId: orgId,
    name,
    amount: amount.toFixed(2),
    stage,
    probability: STAGE_PROBABILITY[stage],
    source,
    contactId: ct(ci),
    companyId: coi === null ? null : co(coi),
    ownerId: team[owner]!,
    expectedCloseAt: closed === null ? new Date(Date.now() + (10 + created) * DAY) : null,
    createdAt: new Date(Date.now() - created * DAY),
    updatedAt: new Date(Date.now() - (closed ?? Math.max(0, created - 3)) * DAY),
  }))
  await db.insert(deal).values(dealRows)
  const dl = (i: number) => dealRows[i]!.id

  type A = [type: string, title: string, days: number, hour: number, done: boolean, owner: number, contactIdx: number | null, dealIdx: number | null]
  const acts: A[] = [
    ["Appel", "Rappeler Youssef pour le devis du site", 0, 10, false, 1, 3, 5],
    ["Rendez-vous", "Présentation maquettes à l'Hôtel Sidi Bou", 0, 15, false, 0, 15, 4],
    ["Tâche", "Envoyer la proposition maintenance à la clinique", 0, 12, false, 1, 9, 7],
    ["Appel", "Relancer Rania (boutique en ligne)", 2, 11, false, 2, 6, 8],
    ["Tâche", "Préparer le contrat de l'application hôtel", 3, 9, false, 0, 15, 4],
    ["Appel", "Qualifier le besoin de Sami (yoga)", 1, 16, false, 2, 5, 6],
    ["Rendez-vous", "Point mensuel BioFarm", -2, 10, false, 2, 4, 3],
    ["Appel", "Appeler Mariem (nouveau prospect Instagram)", -1, 9, false, 0, 12, null],
    ["Tâche", "Publier le rapport Ads de la clinique", -4, 14, false, 1, 1, 1],
    ["Rendez-vous", "Atelier contenu avec Studio Yoga", -7, 11, false, 2, 5, 6],
    ["Tâche", "Mise en ligne du site Les Délices", 45, 10, true, 0, 0, 0],
    ["Appel", "Validation du devis Hôtel Sidi Bou", 9, 15, true, 0, 2, 2],
    ["Rendez-vous", "Lancement campagne Google Ads", 33, 9, true, 1, 1, 1],
    ["Tâche", "Calendrier éditorial BioFarm", 4, 10, true, 2, 4, 3],
    ["Appel", "Premier appel Walid (TikTok)", 1, 17, true, 0, 11, 11],
  ]
  await db.insert(activity).values(
    acts.map(([type, title, days, hour, done, owner, ci, di]) => {
      // days > 0 : dans le passé ; days < 0 : à venir.
      const due = days >= 0 ? ago(days, hour) : new Date(ago(0, hour).getTime() - days * DAY)
      return {
        id: newId(),
        organizationId: orgId,
        type,
        title,
        dueDate: due,
        done,
        completedAt: done ? due : null,
        doneBy: done ? team[owner]! : null,
        ownerId: team[owner]!,
        contactId: ci === null ? null : ct(ci),
        dealId: di === null ? null : dl(di),
        createdAt: new Date(due.getTime() - 3 * DAY),
      }
    }),
  )

  await db.insert(contactNote).values([
    { id: newId(), organizationId: orgId, contactId: ct(15), content: "Veut une application de réservation reliée au site. Budget validé par la direction, décision avant la fin du mois.", authorId: ownerId, authorName: "Vous", createdAt: ago(5) },
    { id: newId(), organizationId: orgId, contactId: ct(3), content: "Compte rendu d'appel : 2 agences, 4 moniteurs. Souhaite que les élèves réservent leurs heures de conduite en ligne.", authorId: karim, authorName: "Karim Trabelsi", createdAt: ago(3) },
    { id: newId(), organizationId: orgId, contactId: ct(5), content: "Très actif sur Instagram, 6 000 abonnés. Intéressé par un pack contenu mensuel.", authorId: ines, authorName: "Ines Gharbi", createdAt: ago(10) },
  ])

  const convs = [
    { contact: 12, channel: "WhatsApp", subject: "Tarifs des cours de yoga en ligne", msgs: [["Bonjour, vous faites aussi des pages pour les studios de yoga ? C'est combien ?", true], ["Bonjour Mariem, oui. Je vous envoie nos formules dans la journée.", false]] },
    { contact: 3, channel: "E-mail", subject: "Devis site auto-école", msgs: [["Bonjour, pouvez-vous m'envoyer le devis détaillé avec la réservation en ligne ?", true]] },
    { contact: 9, channel: "Téléphone", subject: "Renouvellement maintenance", msgs: [["Appel reçu : souhaite renouveler la maintenance et ajouter la prise de rendez-vous.", true], ["Proposition envoyée, rappel prévu aujourd'hui.", false]] },
  ] as const
  for (const [i, c] of convs.entries()) {
    const id = newId()
    await db.insert(conversation).values({ id, organizationId: orgId, contactId: ct(c.contact), channel: c.channel, subject: c.subject, status: "open", priority: i === 0 ? "high" : "normal", assignedTo: team[i % 3]!, createdAt: ago(i + 1) })
    await db.insert(message).values(
      c.msgs.map(([content, fromCustomer], j) => ({
        id: newId(),
        conversationId: id,
        content,
        fromCustomer,
        authorId: fromCustomer ? null : team[i % 3]!,
        authorName: fromCustomer ? `${people[c.contact]![0]} ${people[c.contact]![1]}` : i % 3 === 0 ? "Vous" : i % 3 === 1 ? "Karim Trabelsi" : "Ines Gharbi",
        createdAt: new Date(ago(i + 1).getTime() + j * 3600_000),
      })),
    )
  }

  // Agent déjà formé : agence web (cohérent avec les données de la démo).
  await db.insert(agentProfile).values({
    organizationId: orgId,
    sector: "agence_services",
    tone: "vous_chaleureux",
    languages: ["fr", "darija", "en"],
    answers: {
      activity: "Atelier Nour est une agence digitale à Tunis : création de sites web et de boutiques en ligne, applications mobiles, gestion des réseaux sociaux et campagnes publicitaires (Google, Facebook, Instagram).",
      customers: "PME tunisiennes, commerces, cliniques, agences de voyages et auto-écoles.",
      zones: "Grand Tunis en présentiel, toute la Tunisie et l'étranger à distance.",
      hours: "Du lundi au vendredi, 9 h – 18 h ; le samedi matin sur rendez-vous.",
      contact: "12 rue du Lac Léman, Les Berges du Lac, 1053 Tunis — +216 71 000 000",
      sales_process: "Premier appel gratuit → rendez-vous découverte → devis sous 48 h → acompte de 50 % → réalisation → validation → solde.",
      conditions: "Acompte de 50 % à la commande, solde à la livraison. Paiement par virement ou chèque. Maintenance facturée au trimestre.",
      handoff: "Réclamation, demande de remise, projet de plus de 20 000 TND, ou client mécontent.",
      never: "Ne jamais promettre une date de mise en ligne sans validation de l'équipe ; ne jamais accorder de remise.",
      services: "Sites vitrines, e-commerce, applications mobiles, réseaux sociaux, publicité en ligne, identité visuelle.",
      process: "Cahier des charges, maquettes, développement, tests, mise en ligne, formation.",
      pricing: "Forfait par projet ; abonnement mensuel pour les réseaux sociaux et la maintenance.",
      delays: "Site vitrine : 3 à 4 semaines ; e-commerce : 6 à 8 semaines ; application : 3 à 4 mois.",
    },
    offers: [
      { name: "Site vitrine (5 pages)", price: "à partir de 2 500 TND HT", description: "Design sur mesure, adapté au téléphone, formulaire de contact, référencement de base." },
      { name: "Boutique en ligne", price: "à partir de 8 800 TND HT", description: "Catalogue, paiement à la livraison et en ligne, gestion des commandes." },
      { name: "Gestion réseaux sociaux", price: "1 200 TND HT / mois", description: "12 publications par mois, visuels, réponses aux messages." },
      { name: "Campagne Google Ads", price: "1 500 TND HT / mois", description: "Hors budget publicitaire ; rapport mensuel." },
      { name: "Maintenance", price: "900 TND HT / trimestre", description: "Mises à jour, sauvegardes, petites modifications." },
    ],
    faq: [
      { q: "Combien coûte un site web ?", a: "Un site vitrine commence à 2 500 TND HT ; une boutique en ligne à 8 800 TND HT. Nous envoyons un devis précis sous 48 h après un rendez-vous." },
      { q: "En combien de temps mon site est-il prêt ?", a: "3 à 4 semaines pour un site vitrine, 6 à 8 semaines pour une boutique en ligne, après validation des maquettes." },
      { q: "Proposez-vous le paiement en plusieurs fois ?", a: "Oui : 50 % à la commande, 50 % à la livraison. Pour les gros projets, un échéancier peut être étudié." },
      { q: "Est-ce que je pourrai modifier mon site moi-même ?", a: "Oui, nous vous formons à l'administration du site ; la formation est incluse." },
    ],
    summary:
      "Atelier Nour — agence digitale à Tunis (Berges du Lac).\n\nNous créons des sites vitrines (dès 2 500 TND HT), des boutiques en ligne (dès 8 800 TND HT) et des applications mobiles, et gérons les réseaux sociaux (1 200 TND HT / mois) et les campagnes Google Ads (1 500 TND HT / mois).\n\nClients : PME, commerces, cliniques, agences de voyages. Horaires : lundi-vendredi 9 h – 18 h.\nDéroulé : appel gratuit → rendez-vous → devis sous 48 h → acompte 50 % → réalisation → solde.\n\nJe réponds en français, en darija et en anglais, en vouvoyant avec chaleur. Je passe la main à l'équipe pour une réclamation, une remise ou un projet de plus de 20 000 TND. Je ne promets jamais de date de mise en ligne sans validation, ni de remise.",
    summaryValidatedAt: new Date(),
  })

  await db.insert(billingSettings).values({
    organizationId: orgId,
    legalName: "Atelier Nour SARL",
    address: "12 rue du Lac Léman, Les Berges du Lac, 1053 Tunis",
    taxId: "1234567/A/M/000",
    phone: "+216 71 000 000",
    email: `factures@${DEMO_DOMAIN}`,
    bankDetails: "BIAT — RIB 08 000 0000000000000 00",
    defaultTaxRate: "19",
    stampAmount: "1",
    nextNumber: 7,
    quoteNextNumber: 5,
    autoRemind: true,
  })
  type I = [client: number, companyIdx: number | null, issuedDaysAgo: number, termsDays: number, status: "draft" | "sent", lines: [string, number, number][], paid: number | "all", deal: number | null]
  const invs: I[] = [
    [0, 0, 48, 30, "sent", [["Site e-commerce (conception et développement)", 1, 8800], ["Formation à l'administration du site", 2, 500]], "all", 0],
    [1, 1, 33, 30, "sent", [["Gestion campagne Google Ads — 3 mois", 3, 1500]], "all", 1],
    [2, 2, 7, 30, "sent", [["Refonte du site (acompte 50 %)", 1, 7250]], 3000, 2],
    [4, 4, 40, 15, "sent", [["Gestion réseaux sociaux — mois 1", 1, 1200], ["Création de 12 visuels", 12, 50]], 0, 3],
    [9, 1, 20, 10, "sent", [["Maintenance trimestrielle", 1, 900]], 0, null],
    [3, 3, 0, 30, "draft", [["Site vitrine auto-école", 1, 3200]], 0, 5],
  ]
  const contactEmail = (i: number) => contacts[i]!.email
  // Retenue à la source faite par trois entreprises clientes : un certificat reçu, deux à réclamer.
  const rsRate: Record<number, number> = { 0: 1, 1: 1, 3: 1.5 }
  const invIds: string[] = []
  for (const [n, [client, coi, issued, terms, status, lines, paid, di]] of invs.entries()) {
    const id = newId()
    invIds.push(id)
    const issueDate = addDays(today, -issued)
    const t = computeTotals(lines.map(([, q, p]) => ({ quantity: q, unitPrice: p, taxRate: 19 })), 1, 3)
    const rate = rsRate[n] ?? 0
    const withheld = withholdingAmount(t.subtotal, t.taxTotal, rate, 3)
    await db.insert(invoice).values({
      id,
      organizationId: orgId,
      number: `FAC-${year}-${String(n + 1).padStart(4, "0")}`,
      status,
      companyId: coi === null ? null : co(coi),
      contactId: ct(client),
      dealId: di === null ? null : dl(di),
      clientName: coi === null ? `${people[client]![0]} ${people[client]![1]}` : companies[coi]!.name,
      clientAddress: coi === null ? null : companies[coi]!.address,
      clientEmail: contactEmail(client),
      issueDate,
      dueDate: addDays(issueDate, terms),
      currency: "TND",
      subtotal: String(t.subtotal),
      taxTotal: String(t.taxTotal),
      stamp: String(t.stamp),
      total: String(t.total),
      withholdingRate: String(rate),
      withholding: String(withheld),
      withholdingCertRef: n === 0 ? "TEJ-2026-004512" : null,
      withholdingCertDate: n === 0 ? addDays(issueDate, 20) : null,
      shareToken: status === "sent" ? newId().replace(/-/g, "") : null,
      // La facture BioFarm a déjà reçu une relance automatique.
      reminderCount: n === 3 ? 1 : 0,
      lastRemindedOn: n === 3 ? addDays(today, -18) : null,
      createdAt: ago(issued),
    })
    await db.insert(invoiceItem).values(
      lines.map(([description, quantity, unitPrice], position) => ({ id: newId(), invoiceId: id, position, description, quantity: String(quantity), unitPrice: String(unitPrice), taxRate: "19" })),
    )
    const amount = paid === "all" ? Math.round((t.total - withheld) * 1000) / 1000 : paid
    if (amount > 0) {
      await db.insert(invoicePayment).values({ id: newId(), invoiceId: id, organizationId: orgId, amount: String(amount), paidAt: addDays(issueDate, paid === "all" ? 12 : 2), method: n % 2 ? "virement" : "cheque" })
    }
  }

  // Factures récurrentes : réseaux sociaux chaque mois (envoi automatique), maintenance chaque trimestre (brouillon), hébergement annuel en pause.
  const anchor = (d: string) => Number(d.slice(8, 10))
  const recs: [client: number, companyIdx: number, intervalMonths: number, mode: "draft" | "send", status: "active" | "paused", lines: [string, number, number][], next: string, invoiceIdx: number | null, count: number][] = [
    [4, 4, 1, "send", "active", [["Gestion réseaux sociaux — mois", 1, 1200], ["Création de 12 visuels", 12, 50]], addDays(today, 6), 3, 2],
    [9, 1, 3, "draft", "active", [["Maintenance trimestrielle", 1, 900]], addDays(today, 70), 4, 1],
    [2, 2, 12, "draft", "paused", [["Hébergement et nom de domaine — 1 an", 1, 450]], addDays(today, 40), null, 0],
  ]
  for (const [client, coi, interval, mode, status, lines, next, invIdx, count] of recs) {
    const id = newId()
    await db.insert(invoiceRecurrence).values({
      id,
      organizationId: orgId,
      status,
      companyId: co(coi),
      contactId: ct(client),
      clientName: companies[coi]!.name,
      clientAddress: companies[coi]!.address,
      clientEmail: contactEmail(client),
      applyStamp: true,
      items: lines.map(([description, quantity, unitPrice]) => ({ description, quantity, unitPrice, taxRate: 19 })),
      intervalMonths: interval,
      anchorDay: anchor(next),
      nextDate: next,
      termsDays: 15,
      mode,
      generatedCount: count,
      lastInvoiceId: invIdx === null ? null : invIds[invIdx]!,
      createdAt: ago(60),
    })
    if (invIdx !== null) await db.update(invoice).set({ recurrenceId: id }).where(eq(invoice.id, invIds[invIdx]!))
  }

  // Devis : un en attente, un accepté en ligne (à facturer), un refusé avec la raison, un brouillon.
  type Q = [client: number, companyIdx: number | null, issuedDaysAgo: number, status: "draft" | "sent" | "accepted" | "declined", lines: [string, number, number][], decided: [by: string, note: string | null, daysAgo: number] | null]
  const qs: Q[] = [
    [5, null, 4, "sent", [["Application mobile de réservation (iOS et Android)", 1, 14500], ["Hébergement et maintenance — 12 mois", 12, 150]], null],
    [6, null, 9, "accepted", [["Identité visuelle complète (logo, charte, cartes)", 1, 2400]], ["Rania Ferchichi", "Parfait, on peut démarrer la semaine prochaine.", 2]],
    [7, null, 21, "declined", [["Campagne Google Ads — 6 mois", 6, 1500]], ["Hichem Khelifi", "Budget trop élevé pour cette année, on revient vers vous en mars.", 12]],
    [8, null, 0, "draft", [["Shooting photo produits (40 photos)", 1, 1800]], null],
  ]
  for (const [n, [client, coi, issued, status, lines, decided]] of qs.entries()) {
    const id = newId()
    const issueDate = addDays(today, -issued)
    const t = computeTotals(lines.map(([, q, p]) => ({ quantity: q, unitPrice: p, taxRate: 19 })), 1, 3)
    await db.insert(quote).values({
      id,
      organizationId: orgId,
      number: `DEV-${year}-${String(n + 1).padStart(4, "0")}`,
      status,
      companyId: coi === null ? null : co(coi),
      contactId: ct(client),
      clientName: coi === null ? `${people[client]![0]} ${people[client]![1]}` : companies[coi]!.name,
      clientEmail: contactEmail(client),
      issueDate,
      validUntil: addDays(issueDate, 30),
      currency: "TND",
      subtotal: String(t.subtotal),
      taxTotal: String(t.taxTotal),
      stamp: String(t.stamp),
      total: String(t.total),
      shareToken: newId().replace(/-/g, ""),
      decidedAt: decided ? ago(decided[2]) : null,
      decidedBy: decided?.[0] ?? null,
      decisionNote: decided?.[1] ?? null,
      createdAt: ago(issued),
    })
    await db.insert(quoteItem).values(
      lines.map(([description, quantity, unitPrice], position) => ({ id: newId(), quoteId: id, position, description, quantity: String(quantity), unitPrice: String(unitPrice), taxRate: "19" })),
    )
  }

  const exp: [days: number, category: string, label: string, amount: number, supplier: string | null][] = [
    [5, "Salaires", "Salaires du mois", 4200, null],
    [35, "Salaires", "Salaires du mois", 4200, null],
    [3, "Loyer", "Loyer bureau", 950, "Immobilière du Lac"],
    [33, "Loyer", "Loyer bureau", 950, "Immobilière du Lac"],
    [10, "Logiciels et abonnements", "Flowproodz CRM, Figma, Adobe", 380, null],
    [14, "Marketing et publicité", "Publicité Facebook", 600, "Meta"],
    [20, "Électricité, eau, internet", "Fibre et électricité", 210, "Topnet / STEG"],
  ]
  await db.insert(expense).values(
    exp.map(([days, category, label, amount, supplier]) => ({ id: newId(), organizationId: orgId, spentAt: addDays(today, -days), category, label, amount: String(amount), supplier, createdBy: ownerId })),
  )
}

/** Efface les démos de plus de 24 h (espace, données et comptes). */
export async function cleanupDemos() {
  return db.transaction(async (tx) => {
    const old = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.isDemo, true), lt(organization.createdAt, sql`now() - make_interval(hours => ${DEMO_HOURS})`)))
    if (old.length === 0) return { deleted: 0 }
    const ids = old.map((o) => o.id)
    const users = await tx.select({ id: member.userId }).from(member).where(inArray(member.organizationId, ids))
    await tx.delete(organization).where(inArray(organization.id, ids))
    if (users.length) await tx.delete(user).where(inArray(user.id, users.map((u) => u.id)))
    return { deleted: ids.length }
  })
}
