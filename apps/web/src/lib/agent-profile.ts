// Fiche entreprise de l'Agent : secteurs, questions générales et questions propres à chaque secteur.
// Aucun code serveur ici : utilisé par le formulaire et par le serveur (résumé, complétude).

import type { OfferRules } from "./offer-rules.ts"

type L = { fr: string; en: string }
export type Question = { key: string; label: L; hint?: L; required?: boolean; long?: boolean }

export const SECTORS = [
  "immobilier",
  "voyages",
  "location_voitures",
  "ecommerce",
  "agence_services",
  "restauration",
  "sante",
  "formation",
  "assurance",
  "evenementiel",
  "btp",
  "autre",
] as const
export type Sector = (typeof SECTORS)[number]

export const SECTOR_LABELS: Record<Sector, L> = {
  immobilier: { fr: "Immobilier", en: "Real estate" },
  voyages: { fr: "Agence de voyages", en: "Travel agency" },
  location_voitures: { fr: "Location de voitures", en: "Car rental" },
  ecommerce: { fr: "E-commerce / boutique", en: "E-commerce / shop" },
  agence_services: { fr: "Agence / services aux entreprises", en: "Agency / business services" },
  restauration: { fr: "Restauration / hôtellerie", en: "Restaurant / hospitality" },
  sante: { fr: "Santé / clinique / cabinet", en: "Health / clinic / practice" },
  formation: { fr: "Formation / école", en: "Training / school" },
  assurance: { fr: "Assurance", en: "Insurance" },
  evenementiel: { fr: "Événementiel", en: "Events" },
  btp: { fr: "BTP / travaux", en: "Construction / works" },
  autre: { fr: "Autre activité", en: "Other business" },
}

export const TONES = ["vous_formel", "vous_chaleureux", "tu"] as const
export const TONE_LABELS: Record<(typeof TONES)[number], L> = {
  vous_formel: { fr: "Vouvoiement, ton professionnel", en: "Formal and professional" },
  vous_chaleureux: { fr: "Vouvoiement, ton chaleureux", en: "Polite and warm" },
  tu: { fr: "Tutoiement, ton détendu", en: "Casual and friendly" },
}
export const LANGUAGES = ["fr", "ar", "darija", "en"] as const
export const LANGUAGE_LABELS: Record<(typeof LANGUAGES)[number], L> = {
  fr: { fr: "Français", en: "French" },
  ar: { fr: "Arabe", en: "Arabic" },
  darija: { fr: "Darija tunisienne", en: "Tunisian Darija" },
  en: { fr: "Anglais", en: "English" },
}

const q = (key: string, fr: string, en: string, opts: { hintFr?: string; hintEn?: string; required?: boolean; long?: boolean } = {}): Question => ({
  key,
  label: { fr, en },
  ...(opts.hintFr ? { hint: { fr: opts.hintFr, en: opts.hintEn ?? opts.hintFr } } : {}),
  required: opts.required,
  long: opts.long,
})

/** Questions posées à toutes les entreprises. */
export const GENERAL_QUESTIONS: Question[] = [
  q("activity", "Que fait votre entreprise ?", "What does your business do?", {
    hintFr: "En quelques phrases, comme vous l'expliqueriez à un nouveau client.",
    hintEn: "In a few sentences, as you would explain it to a new client.",
    required: true,
    long: true,
  }),
  q("customers", "Qui sont vos clients ?", "Who are your clients?", { hintFr: "Particuliers, entreprises, touristes, étudiants…", hintEn: "Individuals, companies, tourists, students…", required: true }),
  q("zones", "Où travaillez-vous ?", "Where do you work?", { hintFr: "Villes, régions, livraison dans toute la Tunisie, à l'étranger…", hintEn: "Cities, regions, nationwide delivery, abroad…" }),
  q("hours", "Vos horaires", "Your opening hours", { hintFr: "Ex. : du lundi au samedi, 8 h 30 – 18 h", hintEn: "E.g. Monday to Saturday, 8:30 am – 6 pm" }),
  q("contact", "Adresse, téléphone, site web", "Address, phone, website", { long: true }),
  q("sales_process", "Comment se passe une vente, du premier contact au paiement ?", "How does a sale go, from first contact to payment?", {
    hintFr: "Ex. : demande → visite → devis → acompte de 30 % → livraison → solde.",
    hintEn: "E.g. request → visit → quote → 30% deposit → delivery → balance.",
    required: true,
    long: true,
  }),
  q("conditions", "Conditions de paiement, d'acompte et d'annulation", "Payment, deposit and cancellation terms", { long: true }),
  q("handoff", "Quand l'Agent doit-il passer la main à un humain ?", "When should the Agent hand over to a human?", {
    hintFr: "Ex. : réclamation, demande de remise, montant supérieur à 10 000 TND, client mécontent.",
    hintEn: "E.g. complaint, discount request, amount above 10,000, unhappy client.",
    long: true,
  }),
  q("appt_hours", "Vos horaires de rendez-vous", "Your appointment hours", {
    hintFr: "Pour que l'Agent propose des créneaux. Ex. : Lun-Sam 09:00-12:00 / 14:00-17:00 ; Dim fermé.",
    hintEn: "So the Agent can offer time slots. E.g. Mon-Sat 09:00-12:00 / 14:00-17:00; Sun closed.",
  }),
  q("appt_duration", "Durée d'un rendez-vous (minutes)", "Appointment length (minutes)", { hintFr: "15 à 240. Par défaut : 30.", hintEn: "15 to 240. Default: 30." }),
  q("appt_modes", "Types de rendez-vous proposés", "Appointment types offered", {
    hintFr: "Ex. : visio, téléphone, sur place. « Sur place » n'est proposé que si vous donnez une adresse.",
    hintEn: "E.g. video, phone, on site. On-site is only offered if you give an address.",
  }),
  q("appt_link", "Votre lien de visio permanent (facultatif)", "Your permanent video link (optional)", {
    hintFr: "Ex. : https://meet.google.com/xxx-xxxx-xxx. Sans lien, l'Agent crée un lien Jitsi unique pour chaque rendez-vous.",
    hintEn: "E.g. https://meet.google.com/xxx-xxxx-xxx. Without a link, the Agent creates a unique Jitsi link for each appointment.",
  }),
  q("appt_address", "Adresse des rendez-vous sur place (facultatif)", "On-site appointment address (optional)", {}),
  q("brand_style", "Votre image de marque : comment l'Agent doit parler en votre nom", "Your brand image: how the Agent should speak on your behalf", {
    hintFr: "Ex. : marque premium et élégante, vouvoiement, jamais familier ; ou jeune, dynamique, tutoiement et emojis.",
    hintEn: "E.g. premium and elegant, formal, never casual; or young, dynamic, informal with emojis.",
    long: true,
  }),
  q("brand_forbidden", "Mots et expressions à ne JAMAIS utiliser", "Words and phrases to NEVER use", {
    hintFr: "Séparés par des virgules. Ex. : pas cher, bradé, promo, discount. L'Agent ne les écrira jamais, et une réponse qui en contient est retenue.",
    hintEn: "Separated by commas. E.g. cheap, bargain, promo. The Agent will never write them, and a reply containing one is held back.",
  }),
  q("brand_signature", "Formules à privilégier", "Phrases to prefer", {
    hintFr: "Ex. : « Au plaisir de vous accompagner », « Votre projet, notre priorité ».",
    hintEn: "E.g. \"Happy to help\", \"Your project, our priority\".",
    long: true,
  }),
  q("never", "Ce que l'Agent ne doit JAMAIS dire ou promettre", "What the Agent must NEVER say or promise", {
    hintFr: "Ex. : ne jamais promettre une date de livraison, ne jamais donner de remise.",
    hintEn: "E.g. never promise a delivery date, never give a discount.",
    long: true,
  }),
]

/** Questions propres à chaque secteur. */
export const SECTOR_QUESTIONS: Record<Sector, Question[]> = {
  immobilier: [
    q("transactions", "Vente, location ou les deux ?", "Sales, rentals or both?", { required: true }),
    q("property_types", "Types de biens", "Property types", { hintFr: "Appartements, villas, terrains, bureaux, locations saisonnières…", hintEn: "Flats, villas, land, offices, holiday rentals…", required: true }),
    q("areas", "Quartiers et villes couverts", "Neighbourhoods and cities covered"),
    q("fees", "Frais d'agence et commission", "Agency fees and commission"),
    q("documents", "Documents demandés aux clients", "Documents requested from clients", { long: true }),
    q("visits", "Comment se passent les visites ?", "How do viewings work?", { long: true }),
  ],
  voyages: [
    q("destinations", "Destinations proposées", "Destinations offered", { required: true, long: true }),
    q("packages", "Formules (omra, voyages organisés, billets, hôtels…)", "Packages (umrah, tours, tickets, hotels…)", { required: true, long: true }),
    q("visa", "Aide pour les visas", "Visa assistance"),
    q("deposit", "Acompte et conditions d'annulation", "Deposit and cancellation terms", { long: true }),
    q("groups", "Groupes, entreprises, voyages de noces ?", "Groups, companies, honeymoons?"),
  ],
  location_voitures: [
    q("categories", "Catégories de voitures et tarifs par jour", "Car categories and daily rates", { required: true, long: true }),
    q("deposit", "Caution demandée", "Security deposit", { required: true }),
    q("requirements", "Âge minimum, permis, pièces demandées", "Minimum age, licence, documents required"),
    q("delivery", "Livraison (aéroport, hôtel) et frais", "Delivery (airport, hotel) and fees"),
    q("mileage", "Kilométrage et carburant", "Mileage and fuel policy"),
    q("insurance", "Assurance et franchise", "Insurance and excess"),
  ],
  ecommerce: [
    q("products", "Ce que vous vendez", "What you sell", { required: true, long: true }),
    q("delivery", "Livraison : délais, zones et frais", "Delivery: times, areas and fees", { required: true, long: true }),
    q("payment", "Moyens de paiement (à la livraison, carte, virement…)", "Payment methods (cash on delivery, card, transfer…)"),
    q("returns", "Échanges et retours", "Exchanges and returns", { long: true }),
    q("stock", "Comment vérifier la disponibilité d'un produit ?", "How to check if a product is in stock?"),
  ],
  agence_services: [
    q("services", "Vos services", "Your services", { required: true, long: true }),
    q("process", "Déroulé d'un projet", "How a project runs", { long: true }),
    q("pricing", "Comment fixez-vous vos prix (forfait, jour, abonnement) ?", "How do you price (fixed, daily, subscription)?"),
    q("delays", "Délais habituels", "Usual lead times"),
  ],
  restauration: [
    q("offer", "Cuisine, menus et spécialités", "Cuisine, menus and specialities", { required: true, long: true }),
    q("booking", "Réservations : comment et jusqu'à quand ?", "Bookings: how and how far ahead?"),
    q("delivery", "Livraison et vente à emporter", "Delivery and takeaway"),
    q("events", "Groupes, événements, privatisation", "Groups, events, private hire"),
  ],
  sante: [
    q("specialties", "Spécialités et actes", "Specialities and procedures", { required: true, long: true }),
    q("appointments", "Prise de rendez-vous", "Booking appointments", { required: true }),
    q("prices", "Tarifs, conventions (CNAM, assurances)", "Fees, agreements (national health insurance, insurers)"),
    q("urgent", "Que faire en cas d'urgence ?", "What to do in an emergency?", { hintFr: "L'Agent ne donne jamais d'avis médical.", hintEn: "The Agent never gives medical advice." }),
  ],
  formation: [
    q("programs", "Formations proposées", "Courses offered", { required: true, long: true }),
    q("format", "Format, durée, horaires, présentiel ou en ligne", "Format, length, schedule, in person or online"),
    q("certification", "Certificats et diplômes", "Certificates and diplomas"),
    q("registration", "Inscription et paiement (en plusieurs fois ?)", "Registration and payment (instalments?)"),
  ],
  assurance: [
    q("products", "Produits d'assurance proposés", "Insurance products offered", { required: true, long: true }),
    q("documents", "Documents demandés pour un devis", "Documents needed for a quote"),
    q("claims", "Déclaration d'un sinistre", "How to report a claim", { long: true }),
  ],
  evenementiel: [
    q("events", "Types d'événements", "Types of events", { required: true, long: true }),
    q("capacity", "Capacité, lieux, prestations incluses", "Capacity, venues, included services"),
    q("booking", "Réservation et acompte", "Booking and deposit"),
  ],
  btp: [
    q("works", "Types de travaux", "Types of works", { required: true, long: true }),
    q("areas", "Zones d'intervention", "Areas covered"),
    q("quote", "Comment se fait un devis (visite technique ?)", "How a quote is made (site visit?)"),
    q("delays", "Délais et garanties", "Lead times and guarantees"),
  ],
  autre: [],
}

export type Offer = { name: string; description: string; price: string } & OfferRules
export type Faq = { q: string; a: string }
export type AgentProfileData = {
  sector: Sector | null
  answers: Record<string, string>
  tone: string
  languages: string[]
  offers: Offer[]
  faq: Faq[]
  summary: string | null
  summaryValidated: boolean
  documents: number
  websiteUrl: string | null
  websiteScannedAt: string | null
}

export const MAX_DOCUMENTS = 15
export const MAX_DOCUMENT_BYTES = 3 * 1024 * 1024
export const DOCUMENT_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "text/plain": "TXT",
  "text/csv": "CSV",
  "text/markdown": "MD",
  "image/png": "PNG",
  "image/jpeg": "JPG",
  "image/webp": "WEBP",
}

export type MissingKey = "sector" | "general" | "sectorQuestions" | "offers" | "faq" | "documents" | "summary"

/** Ce que l'Agent sait de l'entreprise, en pourcentage, et ce qui manque. */
export function completeness(p: AgentProfileData) {
  const filled = (qs: Question[]) => qs.filter((x) => x.required).every((x) => (p.answers[x.key] ?? "").trim().length > 0)
  const parts: [MissingKey, number, boolean][] = [
    ["sector", 10, !!p.sector],
    ["general", 25, filled(GENERAL_QUESTIONS)],
    ["sectorQuestions", 15, !!p.sector && filled(SECTOR_QUESTIONS[p.sector])],
    ["offers", 15, p.offers.some((o) => o.name.trim())],
    ["faq", 10, p.faq.filter((f) => f.q.trim() && f.a.trim()).length >= 3],
    ["documents", 10, p.documents > 0],
    ["summary", 15, p.summaryValidated],
  ]
  const score = parts.reduce((n, [, w, ok]) => n + (ok ? w : 0), 0)
  return { score, missing: parts.filter(([, , ok]) => !ok).map(([k]) => k) }
}

/** Résumé « Voici ce que j'ai compris de votre entreprise », construit à partir des réponses (modifiable par le client). */
export function buildSummary(p: Omit<AgentProfileData, "summary" | "summaryValidated" | "documents">, orgName: string, lang: "fr" | "en") {
  const fr = lang === "fr"
  const a = (k: string) => (p.answers[k] ?? "").trim()
  const lines: string[] = []
  const sector = p.sector ? SECTOR_LABELS[p.sector][lang] : ""
  lines.push(fr ? `${orgName}${sector ? ` — ${sector}` : ""}` : `${orgName}${sector ? ` — ${sector}` : ""}`)
  if (a("activity")) lines.push("", a("activity"))
  const facts: [string, string][] = [
    [fr ? "Clients" : "Clients", a("customers")],
    [fr ? "Zones" : "Areas", a("zones")],
    [fr ? "Horaires" : "Hours", a("hours")],
    [fr ? "Coordonnées" : "Contact", a("contact")],
  ]
  const shownFacts = facts.filter(([, v]) => v)
  if (shownFacts.length) lines.push("", ...shownFacts.map(([k, v]) => `${k} : ${v}`))
  if (p.sector) {
    const sq = SECTOR_QUESTIONS[p.sector].filter((x) => a(x.key))
    if (sq.length) lines.push("", ...sq.map((x) => `${x.label[lang].replace(/\s*\?$/, "")} : ${a(x.key)}`))
  }
  const offers = p.offers.filter((o) => o.name.trim())
  if (offers.length) lines.push("", fr ? "Offres et prix :" : "Offers and prices:", ...offers.map((o) => `- ${o.name}${o.price ? ` — ${o.price}` : ""}${o.description ? ` (${o.description})` : ""}`))
  if (a("sales_process")) lines.push("", fr ? `Déroulé d'une vente : ${a("sales_process")}` : `Sales process: ${a("sales_process")}`)
  if (a("conditions")) lines.push(fr ? `Conditions : ${a("conditions")}` : `Terms: ${a("conditions")}`)
  const tone = TONE_LABELS[p.tone as (typeof TONES)[number]]
  const langs = p.languages.map((l) => LANGUAGE_LABELS[l as (typeof LANGUAGES)[number]]?.[lang]).filter(Boolean)
  lines.push("", fr ? `Je réponds ${langs.length ? `en ${langs.join(", ")}` : "en français"}${tone ? `, ${tone.fr.toLowerCase()}` : ""}.` : `I reply ${langs.length ? `in ${langs.join(", ")}` : "in French"}${tone ? `, ${tone.en.toLowerCase()}` : ""}.`)
  if (a("handoff")) lines.push(fr ? `Je passe la main à un humain : ${a("handoff")}` : `I hand over to a human: ${a("handoff")}`)
  if (a("never")) lines.push(fr ? `Je ne dois jamais : ${a("never")}` : `I must never: ${a("never")}`)
  return lines.join("\n").trim()
}
