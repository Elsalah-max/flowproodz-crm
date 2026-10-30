"use client"

export type Role = "Administrateur" | "Manager" | "Conseiller"

export type User = {
  id: string
  name: string
  email: string
  role: Role
  available: boolean
}

export type TeamMember = User

export type StatusLabel = "Nouveau" | "Qualification" | "Proposition" | "Négociation" | "Gagné" | "Perdu"

export type Company = {
  id: string
  name: string
  sector: string
  website: string
  city: string
  phone: string
  createdAt: string
  updatedAt: string
}

export type Contact = {
  id: string
  companyId: string | null
  firstName: string
  lastName: string
  email: string
  phone: string
  role: string
  status: "Actif" | "Prospect" | "Inactif"
  createdAt: string
  updatedAt: string
}

export type Deal = {
  id: string
  title: string
  companyId: string | null
  contactId: string | null
  stage: StatusLabel
  value: number
  probability: number
  ownerId: string | null
  expectedClose: string | null
  createdAt: string
  updatedAt: string
}

export type ActivityType = "Tâche" | "Appel" | "Rendez-vous" | "Note"

export type Activity = {
  id: string
  type: ActivityType
  title: string
  dueAt: string | null
  doneAt: string | null
  ownerId: string | null
  contactId: string | null
  companyId: string | null
  dealId: string | null
  createdAt: string
  updatedAt: string
}

export type ConversationChannel = "WhatsApp" | "E-mail" | "LinkedIn" | "SMS" | "Téléphone"

export type ConversationStatus = "Ouvert" | "Non assigné" | "Résolu"

export type Conversation = {
  id: string
  contactId: string | null
  channel: ConversationChannel
  subject: string
  status: ConversationStatus
  priority: "Basse" | "Normale" | "Haute"
  assigneeId: string | null
  lastMessageAt: string
  createdAt: string
  updatedAt: string
}

export type Message = {
  id: string
  conversationId: string
  body: string
  direction: "entrant" | "sortant"
  createdAt: string
}

export type Rule = {
  id: string
  name: string
  enabled: boolean
  trigger: string
  action: string
  createdAt: string
}

export type SpaceSettings = {
  name: string
  theme: "clair" | "sombre" | "système"
  language: string
}

export type StoreData = {
  users: User[]
  companies: Company[]
  contacts: Contact[]
  deals: Deal[]
  activities: Activity[]
  conversations: Conversation[]
  messages: Message[]
  rules: Rule[]
  settings: SpaceSettings
}

const STORAGE_KEY = "flowproodz_demo_v2"

const defaultUsers: User[] = [
  { id: "user-1", name: "Léa Martin", email: "lea@flowproodz.demo", role: "Administrateur", available: true },
  { id: "user-2", name: "Thomas Dubois", email: "thomas@flowproodz.demo", role: "Manager", available: true },
  { id: "user-3", name: "Camille Petit", email: "camille@flowproodz.demo", role: "Conseiller", available: true },
]

const defaultCompanies: Company[] = [
  { id: "cmp-1", name: "Atlas Conseil", sector: "Logiciels", website: "https://atlas-conseil.test", city: "Paris", phone: "+33 1 23 45 67 89", createdAt: "2026-01-10T08:00:00Z", updatedAt: "2026-01-10T08:00:00Z" },
  { id: "cmp-2", name: "Vert Consulte", sector: "Conseil", website: "https://vert.demo", city: "Lyon", phone: "+33 4 12 34 56 78", createdAt: "2026-02-05T08:00:00Z", updatedAt: "2026-02-05T08:00:00Z" },
  { id: "cmp-3", name: "Océane Logistique", sector: "Transport", website: "https://oceane.demo", city: "Marseille", phone: "+33 4 91 23 45 67", createdAt: "2026-02-20T08:00:00Z", updatedAt: "2026-02-20T08:00:00Z" },
]

const defaultContacts: Contact[] = [
  { id: "ctc-1", companyId: "cmp-1", firstName: "Julien", lastName: "Bernard", email: "julien.bernard@atlas-conseil.test", phone: "+33 1 23 45 67 80", role: "Directeur commercial", status: "Actif", createdAt: "2026-01-12T08:00:00Z", updatedAt: "2026-01-12T08:00:00Z" },
  { id: "ctc-2", companyId: "cmp-1", firstName: "Sophie", lastName: "Leroy", email: "sophie.leroy@atlas-conseil.test", phone: "+33 1 23 45 67 81", role: "Chef de projet", status: "Actif", createdAt: "2026-01-15T08:00:00Z", updatedAt: "2026-01-15T08:00:00Z" },
  { id: "ctc-3", companyId: "cmp-2", firstName: "Marc", lastName: "Durand", email: "marc.durand@vert.demo", phone: "+33 4 12 34 56 79", role: "Fondateur", status: "Prospect", createdAt: "2026-02-08T08:00:00Z", updatedAt: "2026-02-08T08:00:00Z" },
  { id: "ctc-4", companyId: "cmp-3", firstName: "Élise", lastName: "Moreau", email: "elise.moreau@oceane.demo", phone: "+33 4 91 23 45 68", role: "Responsable logistique", status: "Actif", createdAt: "2026-02-22T08:00:00Z", updatedAt: "2026-02-22T08:00:00Z" },
]

const defaultDeals: Deal[] = [
  { id: "deal-1", title: "Intégration CRM Atlas", companyId: "cmp-1", contactId: "ctc-1", stage: "Proposition", value: 45000, probability: 60, ownerId: "user-2", expectedClose: "2026-06-30", createdAt: "2026-03-01T08:00:00Z", updatedAt: "2026-03-01T08:00:00Z" },
  { id: "deal-2", title: "Audit processus Vert Consulte", companyId: "cmp-2", contactId: "ctc-3", stage: "Qualification", value: 18000, probability: 40, ownerId: "user-3", expectedClose: "2026-05-15", createdAt: "2026-03-05T08:00:00Z", updatedAt: "2026-03-05T08:00:00Z" },
  { id: "deal-3", title: "Plateforme logistique Océane", companyId: "cmp-3", contactId: "ctc-4", stage: "Négociation", value: 82000, probability: 75, ownerId: "user-1", expectedClose: "2026-07-10", createdAt: "2026-03-10T08:00:00Z", updatedAt: "2026-03-10T08:00:00Z" },
]

const defaultActivities: Activity[] = [
  { id: "act-1", type: "Tâche", title: "Appeler Julien Bernard", dueAt: new Date().toISOString(), doneAt: null, ownerId: "user-3", contactId: "ctc-1", companyId: null, dealId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: "act-2", type: "Appel", title: "Rendez-vous découverte Marc Durand", dueAt: new Date(Date.now() + 86400000).toISOString(), doneAt: null, ownerId: "user-2", contactId: "ctc-3", companyId: "cmp-2", dealId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: "act-3", type: "Rendez-vous", title: "Réunion Océane Logistique", dueAt: new Date(Date.now() + 172800000).toISOString(), doneAt: null, ownerId: "user-1", contactId: "ctc-4", companyId: "cmp-3", dealId: "deal-3", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: "act-4", type: "Note", title: "Note: lancement projet Atlas", dueAt: null, doneAt: new Date().toISOString(), ownerId: "user-1", contactId: "ctc-1", companyId: "cmp-1", dealId: "deal-1", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
]

const defaultConversations: Conversation[] = [
  { id: "conv-1", contactId: "ctc-1", channel: "WhatsApp", subject: "Suivi intégration CRM", status: "Ouvert", priority: "Haute", assigneeId: "user-3", lastMessageAt: new Date().toISOString(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: "conv-2", contactId: "ctc-3", channel: "E-mail", subject: "Demande de devis audit", status: "Non assigné", priority: "Normale", assigneeId: null, lastMessageAt: new Date().toISOString(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: "conv-3", contactId: "ctc-2", channel: "Téléphone", subject: "Point projet en cours", status: "Résolu", priority: "Basse", assigneeId: "user-2", lastMessageAt: new Date().toISOString(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
]

const defaultMessages: Message[] = [
  { id: "msg-1", conversationId: "conv-1", body: "Bonjour, où en est le déploiement ?", direction: "entrant", createdAt: new Date().toISOString() },
  { id: "msg-2", conversationId: "conv-1", body: "C'est prévu pour la semaine prochaine.", direction: "sortant", createdAt: new Date().toISOString() },
]

const defaultRules: Rule[] = [
  { id: "rule-1", name: "Affecter les nouveaux contacts", enabled: true, trigger: "Création d'un contact", action: "Affecter au conseiller de garde", createdAt: new Date().toISOString() },
  { id: "rule-2", name: "Relance opportunités", enabled: false, trigger: "Opportunité sans activité depuis 7 jours", action: "Envoyer un rappel", createdAt: new Date().toISOString() },
]

const defaultSettings: SpaceSettings = { name: "Flowproodz Démo", theme: "système", language: "fr" }

function seed(): StoreData {
  return {
    users: defaultUsers,
    companies: defaultCompanies,
    contacts: defaultContacts,
    deals: defaultDeals,
    activities: defaultActivities,
    conversations: defaultConversations,
    messages: defaultMessages,
    rules: defaultRules,
    settings: defaultSettings,
  }
}

let cached: StoreData | null = null

export function load(): StoreData {
  if (cached) return cached
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as StoreData
      if (parsed.users.length > 0) {
        cached = parsed
        return parsed
      }
    }
  } catch {}
  const data = seed()
  cached = data
  save(data)
  return data
}

export function save(data: StoreData) {
  cached = data
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {}
}

export function resetDemo() {
  const data = seed()
  save(data)
}

export function useStore() {
  return { load, save, resetDemo, seed }
}
