import { boolean, customType, date, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import type { PriceGrid } from "../../lib/price-grid"

const createdAt = () => timestamp("created_at").notNull().defaultNow()
const updatedAt = () => timestamp("updated_at").notNull().defaultNow()

// --- Authentification (better-auth) ---
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  platformAdmin: boolean("platform_admin").notNull().default(false),
  /** Résumé du matin par e-mail (tâches du jour, retards, nouveaux prospects). */
  dailyDigest: boolean("daily_digest").notNull().default(true),
  mailLang: text("mail_lang").notNull().default("fr"),
  lastDigest: date("last_digest", { mode: "string" }),
  /** Double authentification active (module two-factor de Better Auth). */
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
  /** Message de bienvenue déjà vu (première connexion). */
  welcomedAt: timestamp("welcomed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
})

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// --- Organisation et équipe ---
export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  currency: text("currency").notNull().default("TND"),
  /** Fin de l'abonnement (AAAA-MM-JJ) ; vide = illimité. Accès coupé 2 jours après. */
  paidUntil: date("paid_until", { mode: "string" }),
  suspendedAt: timestamp("suspended_at"),
  /** Dernier e-mail d'abonnement envoyé, sous la forme « AAAA-MM-JJ:étape ». */
  lastReminder: text("last_reminder"),
  /** Jours de délai après l'échéance avant la coupure, et jours avant l'échéance pour le rappel (réglés par client). */
  graceDays: integer("grace_days").notNull().default(2),
  reminderDays: integer("reminder_days").notNull().default(3),
  /** Pack : « essentiel » ou « ia » (agent Oryxos branché). */
  plan: text("plan").notNull().default("essentiel"),
  /** Prix hors taxes de l'abonnement pour billing_months mois, et coordonnées de facturation du client. */
  price: numeric("price", { precision: 14, scale: 3 }),
  billingMonths: integer("billing_months").notNull().default(12),
  billingTaxId: text("billing_tax_id"),
  billingAddress: text("billing_address"),
  /** Espace de démonstration : effacé automatiquement après 24 h. */
  isDemo: boolean("is_demo").notNull().default(false),
  /** Carte « Bien démarrer » masquée par le propriétaire. */
  onboardingHiddenAt: timestamp("onboarding_hidden_at"),
  /** Dernier e-mail de rappel du guide envoyé : 1 (J+2), 2 (J+5), 3 (J+10). */
  onboardingReminder: integer("onboarding_reminder").notNull().default(0),
  /** Appels à l'Agent autorisés par mois. */
  agentQuota: integer("agent_quota").notNull().default(500),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const member = pgTable("member", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("member"),
  createdAt: createdAt(),
})

// --- Données CRM ---
export const company = pgTable("company", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  website: text("website"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  /** Secteur d'activité du client (immobilier, restauration…), même liste que le secteur de l'Agent. */
  sector: text("sector"),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const contact = pgTable("contact", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull().default(""),
  email: text("email"),
  phone: text("phone"),
  country: text("country"),
  /** Informations libres : { "Budget": "5000 TND", "Besoin": "site e-commerce" … }. */
  customFields: jsonb("custom_fields").$type<Record<string, string>>(),
  /** Identifiants de clic publicitaire gardés à l'arrivée (renvoyés à Google/Meta quand la vente est gagnée). */
  adClick: jsonb("ad_click").$type<{ gclid?: string; fbclid?: string; ttclid?: string; at?: string }>(),
  companyId: text("company_id"),
  status: text("status").notNull().default("prospect"),
  /** Secteur d'activité du contact (immobilier, restauration…), même liste que le secteur de l'Agent. */
  sector: text("sector"),
  tags: text("tags"),
  source: text("source"),
  /** D'où vient le contact : form, meta, api, message, manual, import (vide = avant les automatisations). */
  origin: text("origin"),
  campaign: text("campaign"),
  website: text("website"),
  linkedin: text("linkedin"),
  facebook: text("facebook"),
  instagram: text("instagram"),
  twitter: text("twitter"),
  tiktok: text("tiktok"),
  /** Identifiants chez Meta pour les messages privés (Messenger, Instagram). */
  messengerId: text("messenger_id"),
  instagramId: text("instagram_id"),
  /** Responsable chez nous (membre de l'équipe) et date de début de la relation, pour les clients actifs. */
  ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
  clientSince: date("client_since", { mode: "string" }),
  /** Si true, l'Agent ne répond jamais automatiquement à ce contact (géré à la main), mais continue de résumer les échanges dans le CRM. */
  agentDisabled: boolean("agent_disabled").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const deal = pgTable("deal", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull().default("0"),
  stage: text("stage").notNull().default("Prospect"),
  probability: integer("probability").notNull().default(10),
  source: text("source"),
  expectedCloseAt: timestamp("expected_close_at"),
  contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
  companyId: text("company_id").references(() => company.id, { onDelete: "set null" }),
  /** Responsable (membre de l'équipe) ; utilisé par les rapports. */
  ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const activity = pgTable("activity", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  dueDate: timestamp("due_date"),
  done: boolean("done").notNull().default(false),
  completedAt: timestamp("completed_at"),
  contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
  companyId: text("company_id").references(() => company.id, { onDelete: "set null" }),
  dealId: text("deal_id").references(() => deal.id, { onDelete: "set null" }),
  ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
  /** Membre qui a marqué l'activité comme faite. */
  doneBy: text("done_by").references(() => user.id, { onDelete: "set null" }),
  /** Événement Google Agenda créé pour ce rendez-vous (si Google Agenda est connecté). */
  googleEventId: text("google_event_id"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/** Google Agenda connecté à l'espace : rendez-vous créés avec Google Meet, créneaux occupés exclus. */
export const integrationGoogleCalendar = pgTable("integration_google_calendar", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  refreshEnc: text("refresh_enc").notNull(),
  calendarId: text("calendar_id").notNull().default("primary"),
  createdAt: createdAt(),
})

/** Google Analytics (GA4) d'un espace client : visiteurs et pages vues de SON site, affichés dans le CRM. */
export const integrationGoogleAnalytics = pgTable("integration_google_analytics", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  refreshEnc: text("refresh_enc").notNull(),
  propertyId: text("property_id").notNull(),
  propertyName: text("property_name").notNull(),
  createdAt: createdAt(),
})

export const conversation = pgTable("conversation", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
  channel: text("channel").notNull().default("Interne"),
  subject: text("subject").notNull(),
  status: text("status").notNull().default("open"),
  priority: text("priority").notNull().default("normal"),
  assignedTo: text("assigned_to").references(() => user.id, { onDelete: "set null" }),
  /** Agent mis en pause par un humain pour cette conversation ; réponses automatiques de suite. */
  agentPaused: boolean("agent_paused").notNull().default(false),
  agentStreak: integer("agent_streak").notNull().default(0),
  /** Expéditeur structuré d'une conversation « À rapprocher » (phone_e164, email, messenger_id, instagram_id) : permet une association durable exacte. */
  senderKeyType: text("sender_key_type"),
  senderKeyValue: text("sender_key_value"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const message = pgTable("message", {
  id: text("id").primaryKey(),
  conversationId: text("conversation_id")
    .notNull()
    .references(() => conversation.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
  authorName: text("author_name").notNull().default(""),
  fromCustomer: boolean("from_customer").notNull().default(false),
  /** Message écrit par l'Agent. */
  byAgent: boolean("by_agent").notNull().default(false),
  /** Identifiant du message chez Meta (WhatsApp…) et suivi d'envoi : sent, delivered, read, failed. */
  externalId: text("external_id"),
  deliveryStatus: text("delivery_status"),
  /** Comment la réponse est partie : "email" (envoyé), "whatsapp" (ouvert dans WhatsApp), null = note interne. */
  delivery: text("delivery"),
  /** Adresse e-mail ou numéro auquel la réponse a été envoyée. */
  sentTo: text("sent_to"),
  /** Photos et documents envoyés dans ce message (fiche de la bibliothèque et fichiers), null sinon. */
  media: jsonb("media").$type<{ itemId: string; code: string; title: string; files: { id: string; kind: "image" | "document"; name: string }[] }[] | null>(),
  createdAt: createdAt(),
})

// --- Facturation ---
export const billingSettings = pgTable("billing_settings", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  legalName: text("legal_name"),
  address: text("address"),
  taxId: text("tax_id"),
  phone: text("phone"),
  email: text("email"),
  bankDetails: text("bank_details"),
  defaultTaxRate: numeric("default_tax_rate", { precision: 5, scale: 2 }).notNull().default("19"),
  paymentTermsDays: integer("payment_terms_days").notNull().default(30),
  defaultTemplate: text("default_template").notNull().default("classique"),
  prefix: text("prefix").notNull().default("FAC"),
  nextNumber: integer("next_number").notNull().default(1),
  stampAmount: numeric("stamp_amount", { precision: 14, scale: 3 }).notNull().default("0"),
  footerNote: text("footer_note"),
  /** Relance automatique des factures en retard : tous les N jours après l'échéance, au plus remind_max fois. */
  autoRemind: boolean("auto_remind").notNull().default(false),
  remindEveryDays: integer("remind_every_days").notNull().default(7),
  remindMax: integer("remind_max").notNull().default(3),
  /** Devis : préfixe, compteur et durée de validité par défaut (jours). */
  quotePrefix: text("quote_prefix").notNull().default("DEV"),
  quoteNextNumber: integer("quote_next_number").notNull().default(1),
  quoteValidityDays: integer("quote_validity_days").notNull().default(30),
  /** Retenue à la source : taux proposé par défaut et seuil TTC à partir duquel il est suggéré. */
  withholdingRate: numeric("withholding_rate", { precision: 5, scale: 2 }).notNull().default("1"),
  withholdingThreshold: numeric("withholding_threshold", { precision: 14, scale: 3 }).notNull().default("1000"),
  updatedAt: updatedAt(),
})

export const invoice = pgTable("invoice", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  number: text("number").notNull(),
  status: text("status").notNull().default("draft"),
  companyId: text("company_id").references(() => company.id, { onDelete: "set null" }),
  contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
  dealId: text("deal_id").references(() => deal.id, { onDelete: "set null" }),
  clientName: text("client_name").notNull(),
  clientAddress: text("client_address"),
  clientTaxId: text("client_tax_id"),
  clientEmail: text("client_email"),
  emailedAt: timestamp("emailed_at"),
  issueDate: date("issue_date", { mode: "string" }).notNull(),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  template: text("template").notNull().default("classique"),
  currency: text("currency").notNull(),
  subtotal: numeric("subtotal", { precision: 14, scale: 3 }).notNull().default("0"),
  taxTotal: numeric("tax_total", { precision: 14, scale: 3 }).notNull().default("0"),
  stamp: numeric("stamp", { precision: 14, scale: 3 }).notNull().default("0"),
  total: numeric("total", { precision: 14, scale: 3 }).notNull().default("0"),
  /** Retenue à la source faite par le client (taux % du TTC hors timbre, montant) ; net à payer = total − retenue. */
  withholdingRate: numeric("withholding_rate", { precision: 5, scale: 2 }).notNull().default("0"),
  withholding: numeric("withholding", { precision: 14, scale: 3 }).notNull().default("0"),
  withholdingCertRef: text("withholding_cert_ref"),
  withholdingCertDate: date("withholding_cert_date", { mode: "string" }),
  /** Facture créée automatiquement par une facture récurrente. */
  recurrenceId: text("recurrence_id").references((): AnyPgColumn => invoiceRecurrence.id, { onDelete: "set null" }),
  notes: text("notes"),
  shareToken: text("share_token").unique(),
  reminderCount: integer("reminder_count").notNull().default(0),
  lastRemindedOn: date("last_reminded_on", { mode: "string" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const invoiceItem = pgTable("invoice_item", {
  id: text("id").primaryKey(),
  invoiceId: text("invoice_id")
    .notNull()
    .references(() => invoice.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  description: text("description").notNull(),
  quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull().default("1"),
  unitPrice: numeric("unit_price", { precision: 14, scale: 3 }).notNull().default("0"),
  taxRate: numeric("tax_rate", { precision: 5, scale: 2 }).notNull().default("0"),
})

// --- Dépenses ---
export const expense = pgTable("expense", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  spentAt: date("spent_at", { mode: "string" }).notNull(),
  category: text("category").notNull(),
  label: text("label").notNull(),
  amount: numeric("amount", { precision: 14, scale: 3 }).notNull(),
  supplier: text("supplier"),
  notes: text("notes"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const invoicePayment = pgTable("invoice_payment", {
  id: text("id").primaryKey(),
  invoiceId: text("invoice_id")
    .notNull()
    .references(() => invoice.id, { onDelete: "cascade" }),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  amount: numeric("amount", { precision: 14, scale: 3 }).notNull(),
  paidAt: date("paid_at", { mode: "string" }).notNull(),
  method: text("method").notNull().default("virement"),
  reference: text("reference"),
  createdAt: createdAt(),
})

// --- Intégrations ---
export const integrationEmail = pgTable("integration_email", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  host: text("host").notNull(),
  port: integer("port").notNull().default(587),
  secure: boolean("secure").notNull().default(false),
  username: text("username"),
  passwordEnc: text("password_enc"),
  fromName: text("from_name"),
  fromEmail: text("from_email").notNull(),
  provider: text("provider").notNull().default("smtp"),
  oauthRefreshEnc: text("oauth_refresh_enc"),
  oauthEmail: text("oauth_email"),
  updatedAt: updatedAt(),
})

export const integrationCalendar = pgTable("integration_calendar", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
})

export const integrationWebhook = pgTable("integration_webhook", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  secret: text("secret").notNull(),
  events: text("events").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
})

export const integrationWebhookDelivery = pgTable("integration_webhook_delivery", {
  id: text("id").primaryKey(),
  webhookId: text("webhook_id")
    .notNull()
    .references(() => integrationWebhook.id, { onDelete: "cascade" }),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  event: text("event").notNull(),
  statusCode: integer("status_code"),
  ok: boolean("ok").notNull().default(false),
  error: text("error"),
  createdAt: createdAt(),
})

export const integrationApiKey = pgTable("integration_api_key", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  prefix: text("prefix").notNull(),
  scopes: text("scopes").notNull().default("read,write"),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: createdAt(),
})

export const integrationLeadForm = pgTable("integration_lead_form", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
})







export const integrationMeta = pgTable(
  "integration_meta",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    accountId: text("account_id").notNull(),
    accountName: text("account_name").notNull(),
    detail: text("detail"),
    extra: text("extra"),
    tokenEnc: text("token_enc").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.kind] })],
)

export const apiRequestLog = pgTable("api_request_log", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  keyId: text("key_id"),
  keyName: text("key_name"),
  method: text("method").notNull(),
  path: text("path").notNull(),
  status: integer("status").notNull(),
  createdAt: createdAt(),
})

/** E-mails autorisés à créer leur compte quand les inscriptions libres sont fermées. */
export const signupInvite = pgTable("signup_invite", {
  email: text("email").primaryKey(),
  note: text("note"),
  /** Durée offerte à l'inscription, en mois (0 = illimité). */
  months: integer("months").notNull().default(1),
  plan: text("plan").notNull().default("essentiel"),
  emailSentAt: timestamp("email_sent_at"),
  createdAt: createdAt(),
  usedAt: timestamp("used_at"),
})

/** Notes et comptes rendus d'échanges avec un contact. */
export const contactNote = pgTable("contact_note", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  contactId: text("contact_id")
    .notNull()
    .references(() => contact.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  authorId: text("author_id"),
  authorName: text("author_name"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/** Prospects déjà importés depuis les formulaires publicitaires Facebook / Instagram. */
export const metaLead = pgTable(
  "meta_lead",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    leadId: text("lead_id").notNull(),
    contactId: text("contact_id"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.leadId] })],
)

/** Paiements d'abonnement reçus des clients, avec la facture créée dans l'espace de l'administrateur. */
export const subscriptionPayment = pgTable("subscription_payment", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  amount: numeric("amount", { precision: 14, scale: 3 }).notNull(),
  currency: text("currency").notNull(),
  months: integer("months").notNull(),
  paidAt: date("paid_at", { mode: "string" }).notNull(),
  method: text("method").notNull().default("virement"),
  periodFrom: date("period_from", { mode: "string" }),
  periodTo: date("period_to", { mode: "string" }),
  invoiceId: text("invoice_id").references(() => invoice.id, { onDelete: "set null" }),
  invoiceNumber: text("invoice_number"),
  emailedAt: timestamp("emailed_at"),
  createdAt: createdAt(),
})

/** Automatisations e-mail d'un espace (une ligne par type, absente = désactivée). */
export const automation = pgTable(
  "automation",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    delayDays: integer("delay_days").notNull().default(3),
    includeManual: boolean("include_manual").notNull().default(false),
    enabledAt: timestamp("enabled_at"),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.kind] })],
)

/** Historique des envois automatiques (un seul envoi par déclencheur grâce à l'index unique org/kind/ref). */
export const automationLog = pgTable("automation_log", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  ref: text("ref").notNull(),
  contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
  sentTo: text("sent_to"),
  subject: text("subject"),
  status: text("status").notNull().default("pending"),
  error: text("error"),
  createdAt: createdAt(),
})

/** Devis : accepté ou refusé en ligne par le client, puis transformé en facture. */
export const quote = pgTable("quote", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  number: text("number").notNull(),
  status: text("status").notNull().default("draft"),
  companyId: text("company_id").references(() => company.id, { onDelete: "set null" }),
  contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
  clientName: text("client_name").notNull(),
  clientAddress: text("client_address"),
  clientTaxId: text("client_tax_id"),
  clientEmail: text("client_email"),
  issueDate: date("issue_date", { mode: "string" }).notNull(),
  validUntil: date("valid_until", { mode: "string" }).notNull(),
  template: text("template").notNull().default("classique"),
  currency: text("currency").notNull(),
  subtotal: numeric("subtotal", { precision: 14, scale: 3 }).notNull().default("0"),
  taxTotal: numeric("tax_total", { precision: 14, scale: 3 }).notNull().default("0"),
  stamp: numeric("stamp", { precision: 14, scale: 3 }).notNull().default("0"),
  total: numeric("total", { precision: 14, scale: 3 }).notNull().default("0"),
  notes: text("notes"),
  shareToken: text("share_token").unique(),
  emailedAt: timestamp("emailed_at"),
  decidedAt: timestamp("decided_at"),
  decidedBy: text("decided_by"),
  decisionNote: text("decision_note"),
  invoiceId: text("invoice_id").references(() => invoice.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const quoteItem = pgTable("quote_item", {
  id: text("id").primaryKey(),
  quoteId: text("quote_id")
    .notNull()
    .references(() => quote.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  description: text("description").notNull(),
  quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull().default("1"),
  unitPrice: numeric("unit_price", { precision: 14, scale: 3 }).notNull().default("0"),
  taxRate: numeric("tax_rate", { precision: 5, scale: 2 }).notNull().default("0"),
})

// --- Factures récurrentes ---
export type RecurrenceItem = { description: string; quantity: number; unitPrice: number; taxRate: number }
export const invoiceRecurrence = pgTable("invoice_recurrence", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** active, paused, ended */
  status: text("status").notNull().default("active"),
  companyId: text("company_id").references(() => company.id, { onDelete: "set null" }),
  contactId: text("contact_id").references(() => contact.id, { onDelete: "set null" }),
  clientName: text("client_name").notNull(),
  clientAddress: text("client_address"),
  clientTaxId: text("client_tax_id"),
  clientEmail: text("client_email"),
  template: text("template").notNull().default("classique"),
  applyStamp: boolean("apply_stamp").notNull().default(false),
  withholdingRate: numeric("withholding_rate", { precision: 5, scale: 2 }).notNull().default("0"),
  notes: text("notes"),
  items: jsonb("items").$type<RecurrenceItem[]>().notNull(),
  intervalMonths: integer("interval_months").notNull().default(1),
  anchorDay: integer("anchor_day").notNull(),
  nextDate: date("next_date", { mode: "string" }).notNull(),
  endDate: date("end_date", { mode: "string" }),
  termsDays: integer("terms_days").notNull().default(30),
  /** draft : brouillon à vérifier ; send : envoyée automatiquement par e-mail */
  mode: text("mode").notNull().default("draft"),
  generatedCount: integer("generated_count").notNull().default(0),
  lastInvoiceId: text("last_invoice_id"),
  lastRunAt: timestamp("last_run_at"),
  lastError: text("last_error"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

// --- Agent : fiche entreprise et documents ---
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" })

export const agentProfile = pgTable("agent_profile", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  sector: text("sector"),
  answers: jsonb("answers").$type<Record<string, string>>().notNull().default({}),
  tone: text("tone").notNull().default("vous_chaleureux"),
  languages: jsonb("languages").$type<string[]>().notNull().default(["fr"]),
  offers: jsonb("offers").$type<{ name: string; description: string; price: string; priceRule?: "direct" | "indicative" | "quote"; discountRule?: "owner" | "none" | "margin"; marginPct?: number; counterpart?: string; askFirst?: string; grid?: PriceGrid }[]>().notNull().default([]),
  faq: jsonb("faq").$type<{ q: string; a: string }[]>().notNull().default([]),
  summary: text("summary"),
  summaryValidatedAt: timestamp("summary_validated_at"),
  /** Site web du client : scanné à la demande pour pré-remplir la fiche (secteur, activité, offres). */
  websiteUrl: text("website_url"),
  websiteScannedAt: timestamp("website_scanned_at"),
  /** brouillon | a_verifier | valide | actif | archive — aucune activation automatique (migration 059). */
  configState: text("config_state").notNull().default("brouillon"),
  configStateChangedAt: timestamp("config_state_changed_at"),
  /** Questions déjà posées / laissées de côté pendant l'entretien de configuration : { asked: {...}, skipped: {...} }. */
  configProgress: jsonb("config_progress").$type<{ asked?: Record<string, string>; skipped?: Record<string, string> }>().notNull().default({}),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/**
 * Statut et provenance de chaque champ de la fiche : confirmé par le client, proposé par l'Agent, incomplet,
 * à vérifier, interdit ou privé. Une ligne par champ et par entreprise.
 */
export const agentConfigField = pgTable(
  "agent_config_field",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    fieldKey: text("field_key").notNull(),
    /** confirme | propose | incomplet | a_verifier | interdit */
    status: text("status").notNull().default("propose"),
    /** conversation | formulaire | agent | import | revue */
    source: text("source").notNull().default("agent"),
    confirmedAt: timestamp("confirmed_at"),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.fieldKey] })],
)

/** Historique des changements d'un champ : ancienne valeur, nouvelle valeur, date, auteur, confirmation du client. */
export const agentConfigChange = pgTable("agent_config_change", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  fieldKey: text("field_key").notNull(),
  oldValue: text("old_value").notNull().default(""),
  newValue: text("new_value").notNull().default(""),
  /** conversation | formulaire | agent | import | revue */
  source: text("source").notNull(),
  authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
  authorName: text("author_name").notNull().default(""),
  confirmed: boolean("confirmed").notNull().default(false),
  createdAt: createdAt(),
})

/** Conversation de configuration : permet de reprendre l'entretien là où il s'est arrêté. */
export const agentConfigMessage = pgTable("agent_config_message", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** user | assistant | system */
  role: text("role").notNull(),
  content: text("content").notNull(),
  updates: jsonb("updates").$type<{ key: string; status: string }[]>().notNull().default([]),
  createdAt: createdAt(),
})

/** Vérification périodique de la configuration : proposée chaque semaine, jamais imposée. */
export const agentConfigReview = pgTable("agent_config_review", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  lastDoneAt: timestamp("last_done_at"),
  nextDueAt: timestamp("next_due_at").notNull().defaultNow(),
  snoozedUntil: timestamp("snoozed_until"),
  doneCount: integer("done_count").notNull().default(0),
  lastAnswers: jsonb("last_answers").$type<Record<string, string>>().notNull().default({}),
  updatedAt: updatedAt(),
})

/** Scénario de test avant activation, adapté au secteur et corrigeable par le client. */
export const agentQaScenario = pgTable("agent_qa_scenario", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** horaires | services | prix | devis | remise | client_mecontent | hors_sujet | inconnu | humain */
  intent: text("intent").notNull(),
  question: text("question").notNull(),
  expected: text("expected").notNull().default(""),
  /** proposed | approved | rejected */
  status: text("status").notNull().default("proposed"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const agentDocument = pgTable("agent_document", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  textContent: text("text_content"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
})

// --- Module Clients : documents et campagnes/projets liés à un contact (client actif) ---
export const contactDocument = pgTable("contact_document", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  contactId: text("contact_id")
    .notNull()
    .references(() => contact.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  textContent: text("text_content"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
})

/** Campagne publicitaire (agence) ou projet/service mené pour ce client, saisi à la main. */
export const contactCampaign = pgTable("contact_campaign", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  contactId: text("contact_id")
    .notNull()
    .references(() => contact.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  platform: text("platform"),
  budget: numeric("budget", { precision: 12, scale: 2 }),
  startDate: date("start_date", { mode: "string" }),
  endDate: date("end_date", { mode: "string" }),
  status: text("status").notNull().default("en_cours"),
  results: text("results"),
  link: text("link"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const agentSettings = pgTable("agent_settings", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  inboxEnabled: boolean("inbox_enabled").notNull().default(false),
  /** manual, validation, auto */
  replyMode: text("reply_mode").notNull().default("validation"),
  offHoursOnly: boolean("off_hours_only").notNull().default(false),
  officeStart: text("office_start").notNull().default("08:30"),
  officeEnd: text("office_end").notNull().default("18:00"),
  officeDays: jsonb("office_days").$type<number[]>().notNull().default([1, 2, 3, 4, 5, 6]),
  maxAutoReplies: integer("max_auto_replies").notNull().default(3),
  /** Prénom donné à l'Agent : il se présente ainsi au premier message du client (sinon reste anonyme, « l'équipe »). */
  agentName: text("agent_name"),
  /** Numéro WhatsApp du propriétaire : les messages reçus de ce numéro vont à la discussion Agent (CRM), pas aux clients ; l'Agent y notifie aussi les signaux importants. */
  ownerWhatsapp: text("owner_whatsapp"),
  updatedAt: updatedAt(),
})

export const agentUsage = pgTable("agent_usage", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
  cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
  costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  createdAt: createdAt(),
})

export const agentChat = pgTable("agent_chat", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const agentChatMessage = pgTable("agent_chat_message", {
  id: text("id").primaryKey(),
  chatId: text("chat_id")
    .notNull()
    .references(() => agentChat.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  createdAt: createdAt(),
})

export const agentAction = pgTable("agent_action", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** chat (demande d'un membre) ou inbox (réponse à un client) */
  source: text("source").notNull(),
  chatId: text("chat_id").references(() => agentChat.id, { onDelete: "cascade" }),
  conversationId: text("conversation_id").references(() => conversation.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  summary: text("summary").notNull(),
  /** pending, done, cancelled, failed */
  status: text("status").notNull().default("pending"),
  result: text("result"),
  decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
  decidedAt: timestamp("decided_at"),
  createdAt: createdAt(),
})

/**
 * Association durable d'un expéditeur à une fiche, créée seulement après un rattachement manuel avec la case cochée (migration 046).
 * Clé exacte et structurée, propre à l'espace et au canal ; révocable (revokedAt) ; jamais les 8 derniers chiffres ni un titre.
 */
export const contactAlias = pgTable("contact_alias", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  contactId: text("contact_id")
    .notNull()
    .references(() => contact.id, { onDelete: "cascade" }),
  /** WhatsApp, E-mail, Messenger, Instagram. */
  channel: text("channel").notNull(),
  /** phone_e164, email, messenger_id, instagram_id. */
  keyType: text("key_type").notNull(),
  keyValue: text("key_value").notNull(),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  revokedAt: timestamp("revoked_at"),
  revokedBy: text("revoked_by").references(() => user.id, { onDelete: "set null" }),
})

/** Question posée au propriétaire pendant une conversation client (ex. accorder une remise) : sa réponse WhatsApp est relayée au client. */
export const agentOwnerQuestion = pgTable("agent_owner_question", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  conversationId: text("conversation_id")
    .notNull()
    .references(() => conversation.id, { onDelete: "cascade" }),
  question: text("question").notNull(),
  /** pending, answered */
  status: text("status").notNull().default("pending"),
  answeredAt: timestamp("answered_at"),
  /** Réponse brute donnée par le propriétaire (REPONSE xxx : …), gardée pour pouvoir l'ajouter à la FAQ. */
  answer: text("answer"),
  /** none : à traiter ; added : ajoutée à la FAQ ; dismissed : ignorée (ne sera plus proposée). */
  faqStatus: text("faq_status").notNull().default("none"),
  createdAt: createdAt(),
})

// --- Paiement en ligne (Konnect) ---
export const integrationKonnect = pgTable("integration_konnect", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  apiKeyEnc: text("api_key_enc").notNull(),
  walletId: text("wallet_id").notNull(),
  sandbox: boolean("sandbox").notNull().default(false),
  createdAt: createdAt(),
})

/** Conversions publicitaires : réglages Meta (API Conversions) et Google (fichier relu par Google Ads). */
export const integrationConversions = pgTable("integration_conversions", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  metaDatasetId: text("meta_dataset_id"),
  metaTokenEnc: text("meta_token_enc"),
  metaTestCode: text("meta_test_code"),
  googleFeedToken: text("google_feed_token").unique(),
  googleWonName: text("google_won_name").notNull().default("Vente CRM"),
  googleQualifiedName: text("google_qualified_name").notNull().default("Prospect qualifié CRM"),
  createdAt: createdAt(),
})

/** Statistiques Google Ads : réglages (jeton secret de l'adresse où le script Google Ads envoie les chiffres). */
export const integrationGoogleAdsStats = pgTable("integration_google_ads_stats", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  customerId: text("customer_id"),
  accountName: text("account_name"),
  currency: text("currency"),
  lastPushAt: timestamp("last_push_at"),
  createdAt: createdAt(),
})

/** Statistiques Google Ads : une ligne par campagne et par jour (remplacée à chaque envoi du script). */
export const googleAdsDaily = pgTable(
  "google_ads_daily",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").notNull(),
    day: date("day").notNull(),
    campaignName: text("campaign_name").notNull(),
    cost: numeric("cost", { precision: 14, scale: 3 }).notNull().default("0"),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    conversions: numeric("conversions", { precision: 12, scale: 2 }).notNull().default("0"),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.campaignId, t.day] })],
)

/** Chaque conversion (prospect qualifié, vente gagnée) figée une seule fois : renvoyée telle quelle à Meta et à Google. */
export const adConversion = pgTable(
  "ad_conversion",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    dealId: text("deal_id").notNull(),
    /** qualified | won */
    kind: text("kind").notNull(),
    contactId: text("contact_id"),
    occurredAt: timestamp("occurred_at").notNull(),
    value: numeric("value", { precision: 14, scale: 3 }).notNull().default("0"),
    currency: text("currency").notNull().default("TND"),
    metaSentAt: timestamp("meta_sent_at"),
    metaError: text("meta_error"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.dealId, t.kind] })],
)

/** Identifiants des autres moyens de paiement en ligne d'un espace (Flouci, ClicToPay). Le secret est chiffré. */
export const integrationPayment = pgTable(
  "integration_payment",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** flouci | clictopay */
    provider: text("provider").notNull(),
    publicKey: text("public_key").notNull(),
    secretEnc: text("secret_enc").notNull(),
    sandbox: boolean("sandbox").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.provider] })],
)

export const onlinePayment = pgTable("online_payment", {
  id: text("id").primaryKey(),
  /** konnect | flouci | clictopay */
  provider: text("provider").notNull().default("konnect"),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** invoice (facture d'un client de l'espace) ou subscription (abonnement Flowproodz) */
  purpose: text("purpose").notNull(),
  invoiceId: text("invoice_id").references(() => invoice.id, { onDelete: "cascade" }),
  paymentRef: text("payment_ref").notNull().unique(),
  payUrl: text("pay_url").notNull(),
  amount: numeric("amount", { precision: 14, scale: 3 }).notNull(),
  currency: text("currency").notNull(),
  months: integer("months"),
  /** pending, completed */
  status: text("status").notNull().default("pending"),
  createdAt: createdAt(),
  completedAt: timestamp("completed_at"),
})

// --- Sécurité ---
/** Double authentification : secret de l'application et codes de secours (gérés par Better Auth). */
export const twoFactor = pgTable("two_factor", {
  id: text("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  verified: boolean("verified").default(true),
  failedVerificationCount: integer("failed_verification_count").default(0),
  lockedUntil: timestamp("locked_until"),
})

/** Journal des actions d'un espace : qui a fait quoi et quand. */
export const auditLog = pgTable("audit_log", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  userName: text("user_name").notNull().default(""),
  action: text("action").notNull(),
  summary: text("summary").notNull(),
  targetType: text("target_type"),
  targetId: text("target_id"),
  ip: text("ip"),
  createdAt: createdAt(),
})

// --- Bibliothèque de l'Agent : photos et documents que l'Agent peut envoyer à un client (migration 047) ---
export const mediaItem = pgTable("media_item", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** Identifiant court et lisible que l'Agent utilise pour choisir la fiche (B1, B2…), unique dans l'espace. */
  code: text("code").notNull(),
  title: text("title").notNull(),
  /** Ce que l'Agent est en droit de dire de cette fiche : il ne décrit jamais rien d'autre. */
  description: text("description").notNull().default(""),
  archived: boolean("archived").notNull().default(false),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const mediaFile = pgTable("media_file", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  itemId: text("item_id")
    .notNull()
    .references(() => mediaItem.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  caption: text("caption").notNull().default(""),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
})

/** Dossier commercial vivant d'un contact (migration 048) : besoin, faits, promesses, validations en attente, prochaine action. */
export const contactBrief = pgTable(
  "contact_brief",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    wants: text("wants").notNull().default(""),
    known: jsonb("known").$type<{ text: string; source: string }[]>().notNull().default([]),
    promises: jsonb("promises").$type<{ text: string; since: string; done: boolean }[]>().notNull().default([]),
    pending: jsonb("pending").$type<string[]>().notNull().default([]),
    nextAction: text("next_action").notNull().default(""),
    editedByOwner: boolean("edited_by_owner").notNull().default(false),
    /** Qualification BANT : budget et délai évoqués (texte libre, "" = pas encore su) ; decisionMaker : "oui" | "non" | "". */
    budget: text("budget").notNull().default(""),
    timeline: text("timeline").notNull().default(""),
    decisionMaker: text("decision_maker").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.contactId] })],
)

/** Audit de fiabilité de l'Agent (migration 049) : situations types rejouées sur la fiche de l'entreprise, score et détail. */
export const agentAudit = pgTable("agent_audit", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("running"),
  score: integer("score"),
  critical: integer("critical"),
  verdict: text("verdict"),
  details: jsonb("details").$type<unknown[]>().notNull().default([]),
  commercial: jsonb("commercial"),
  profileUpdatedAt: timestamp("profile_updated_at"),
  error: text("error"),
  startedBy: text("started_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  finishedAt: timestamp("finished_at"),
})

/** WhatsApp multi-clients via Kapso (migration 057) : coexiste avec integration_meta (connexion Meta directe du compte éditeur). */
export const integrationKapso = pgTable("integration_kapso", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  customerId: text("customer_id").notNull(),
  phoneNumberId: text("phone_number_id").unique(),
  phoneNumber: text("phone_number"),
  webhookId: text("webhook_id"),
  webhookSecretEnc: text("webhook_secret_enc"),
  /** pending | connected | disconnected */
  status: text("status").notNull().default("pending"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/** Intégrations OAuth clients via Composio (migration 057) : limitées strictement aux plateformes de la liste blanche Flowproodz. */
export const integrationComposio = pgTable(
  "integration_composio",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** gmail | googlecalendar | googleanalytics | googlesheets | facebook | instagram */
    toolkit: text("toolkit").notNull(),
    authConfigId: text("auth_config_id").notNull(),
    connectedAccountId: text("connected_account_id").notNull(),
    accountLabel: text("account_label"),
    /** pending | active | disconnected */
    status: text("status").notNull().default("pending"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.toolkit] })],
)
