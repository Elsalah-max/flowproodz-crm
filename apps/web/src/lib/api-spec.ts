// Description de l'API publique v1 : source unique pour la documentation (/docs/api) et le fichier OpenAPI.
// Aucun code serveur ici : ce module est aussi utilisé par l'interface.

export const API_VERSION = "1.0.0"
export const API_RATE_LIMIT_PER_MINUTE = 120

type FieldType = "string" | "number" | "boolean" | "array" | "object"
export type Field = { type: FieldType; required?: boolean; description?: string; enum?: readonly string[] }
export type Endpoint = {
  method: "GET" | "POST" | "PATCH" | "DELETE"
  path: string
  /** « read » : clé en lecture seule suffisante. « write » : clé en lecture et écriture. */
  scope: "read" | "write"
  tag: string
  summary: string
  query?: Record<string, Field>
  body?: Record<string, Field>
}

const STAGES = ["Prospect", "Qualification", "Proposition", "Négociation", "Gagnée", "Perdue"] as const
const SOURCES = ["Sortant", "Recommandation", "Entrant", "Partenaire", "Autre"] as const
const CONTACT_STATUS = ["prospect", "actif", "inactif"] as const
const ACTIVITY_TYPES = ["Tâche", "Appel", "Rendez-vous", "Note"] as const
const INVOICE_STATUS = ["draft", "sent", "partial", "paid", "overdue", "void"] as const
const PAYMENT_METHODS = ["virement", "especes", "cheque", "carte", "autre"] as const

const page: Record<string, Field> = {
  limit: { type: "number", description: "Nombre de résultats (1 à 200, 50 par défaut)." },
  offset: { type: "number", description: "Nombre de résultats à sauter (0 par défaut)." },
}
const contactFields: Record<string, Field> = {
  firstName: { type: "string", description: "Prénom" },
  lastName: { type: "string", description: "Nom" },
  email: { type: "string", description: "Adresse e-mail (unique dans l'espace)" },
  phone: { type: "string", description: "Téléphone (avec ou sans indicatif)" },
  country: { type: "string", description: "Pays, code ISO à deux lettres (TN, MA, FR…). Absent : déduit de l'indicatif du téléphone." },
  status: { type: "string", enum: CONTACT_STATUS, description: "Statut du contact (« prospect » par défaut)" },
  source: { type: "string", description: "Origine : Facebook, WhatsApp, Site web…" },
  campaign: { type: "string", description: "Nom de la campagne" },
  companyId: { type: "string", description: "Identifiant d'une entreprise existante" },
  tags: { type: "string", description: "Étiquettes séparées par des virgules" },
  website: { type: "string" },
  linkedin: { type: "string" },
  facebook: { type: "string" },
  instagram: { type: "string" },
  twitter: { type: "string" },
  tiktok: { type: "string" },
  customFields: { type: "object", description: "Informations libres, clé → valeur (ex. { \"Budget\": \"5000 TND\" }). En création : la liste complète. En modification : fusionnée avec l'existant, une valeur vide retire l'information." },
}
const withRequired = (f: Record<string, Field>, names: string[]) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, names.includes(k) ? { ...v, required: true } : v]))

export const API_ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/me", scope: "read", tag: "Compte", summary: "Informations sur l'espace et sur la clé utilisée (nom, droits, monnaie)." },
  { method: "GET", path: "/stages", scope: "read", tag: "Opportunités", summary: "Étapes du pipeline avec leur probabilité de réussite." },

  { method: "GET", path: "/contacts", scope: "read", tag: "Contacts", summary: "Liste des contacts (recherche, filtres, pagination).", query: { q: { type: "string", description: "Recherche dans le nom, l'e-mail et le téléphone." }, status: { type: "string", enum: CONTACT_STATUS }, source: { type: "string" }, updated_since: { type: "string", description: "Date ISO : seulement les contacts modifiés depuis." }, ...page } },
  { method: "GET", path: "/contacts/{id}", scope: "read", tag: "Contacts", summary: "Détail d'un contact." },
  { method: "POST", path: "/contacts", scope: "write", tag: "Contacts", summary: "Crée un contact. Répond 409 si l'e-mail ou le téléphone existe déjà (avec l'identifiant du contact existant).", body: withRequired(contactFields, ["firstName"]) },
  { method: "POST", path: "/contacts/bulk", scope: "write", tag: "Contacts", summary: "Importe jusqu'à 500 contacts d'un coup. Les doublons (e-mail ou téléphone) sont ignorés : on peut relancer sans risque.", body: { contacts: { type: "array", required: true, description: "Liste d'objets contact (mêmes champs que POST /contacts)." } } },
  { method: "PATCH", path: "/contacts/{id}", scope: "write", tag: "Contacts", summary: "Modifie un contact (seuls les champs envoyés changent).", body: contactFields },
  { method: "DELETE", path: "/contacts/{id}", scope: "write", tag: "Contacts", summary: "Archive un contact (il disparaît des listes, ses données sont conservées)." },

  { method: "GET", path: "/companies", scope: "read", tag: "Entreprises", summary: "Liste des entreprises.", query: { q: { type: "string" }, ...page } },
  { method: "GET", path: "/companies/{id}", scope: "read", tag: "Entreprises", summary: "Détail d'une entreprise." },
  { method: "POST", path: "/companies", scope: "write", tag: "Entreprises", summary: "Crée une entreprise.", body: { name: { type: "string", required: true }, website: { type: "string" }, email: { type: "string" }, phone: { type: "string" }, address: { type: "string" } } },
  { method: "PATCH", path: "/companies/{id}", scope: "write", tag: "Entreprises", summary: "Modifie une entreprise.", body: { name: { type: "string" }, website: { type: "string" }, email: { type: "string" }, phone: { type: "string" }, address: { type: "string" } } },
  { method: "DELETE", path: "/companies/{id}", scope: "write", tag: "Entreprises", summary: "Archive une entreprise." },

  { method: "GET", path: "/deals", scope: "read", tag: "Opportunités", summary: "Liste des opportunités.", query: { q: { type: "string" }, stage: { type: "string", enum: STAGES }, contactId: { type: "string" }, companyId: { type: "string" }, ...page } },
  { method: "GET", path: "/deals/{id}", scope: "read", tag: "Opportunités", summary: "Détail d'une opportunité." },
  { method: "POST", path: "/deals", scope: "write", tag: "Opportunités", summary: "Crée une opportunité (étape « Prospect » par défaut).", body: { name: { type: "string", required: true }, amount: { type: "number", description: "Montant dans la monnaie de l'espace" }, stage: { type: "string", enum: STAGES }, source: { type: "string", enum: SOURCES }, expectedCloseAt: { type: "string", description: "Date ISO de clôture prévue" }, contactId: { type: "string" }, companyId: { type: "string" } } },
  { method: "PATCH", path: "/deals/{id}", scope: "write", tag: "Opportunités", summary: "Modifie une opportunité. Changer l'étape met à jour la probabilité ; passer à « Gagnée » déclenche l'événement deal.won.", body: { name: { type: "string" }, amount: { type: "number" }, stage: { type: "string", enum: STAGES }, source: { type: "string", enum: SOURCES }, expectedCloseAt: { type: "string" }, contactId: { type: "string" }, companyId: { type: "string" } } },
  { method: "DELETE", path: "/deals/{id}", scope: "write", tag: "Opportunités", summary: "Archive une opportunité." },

  { method: "GET", path: "/activities", scope: "read", tag: "Activités", summary: "Liste des tâches, appels, rendez-vous et notes.", query: { done: { type: "boolean" }, type: { type: "string", enum: ACTIVITY_TYPES }, contactId: { type: "string" }, due_before: { type: "string", description: "Date ISO : échéance avant cette date." }, ...page } },
  { method: "POST", path: "/activities", scope: "write", tag: "Activités", summary: "Crée une activité.", body: { title: { type: "string", required: true }, type: { type: "string", enum: ACTIVITY_TYPES }, description: { type: "string" }, dueDate: { type: "string", description: "Date ISO" }, contactId: { type: "string" }, companyId: { type: "string" }, dealId: { type: "string" } } },
  { method: "PATCH", path: "/activities/{id}", scope: "write", tag: "Activités", summary: "Modifie une activité ou la marque comme faite.", body: { title: { type: "string" }, description: { type: "string" }, dueDate: { type: "string" }, done: { type: "boolean" } } },
  { method: "DELETE", path: "/activities/{id}", scope: "write", tag: "Activités", summary: "Supprime une activité." },

  { method: "GET", path: "/invoices", scope: "read", tag: "Factures", summary: "Liste des factures avec leur statut calculé, le montant payé et le solde.", query: { status: { type: "string", enum: INVOICE_STATUS, description: "« overdue » = en retard de paiement." }, contactId: { type: "string" }, due_before: { type: "string", description: "Date AAAA-MM-JJ : échéance avant cette date." }, ...page } },
  { method: "GET", path: "/invoices/{id}", scope: "read", tag: "Factures", summary: "Détail d'une facture : lignes, paiements, solde." },
  { method: "POST", path: "/invoices/{id}/payments", scope: "write", tag: "Factures", summary: "Enregistre un paiement reçu (virement, espèces…). Refusé s'il dépasse le solde.", body: { amount: { type: "number", required: true }, paidAt: { type: "string", description: "AAAA-MM-JJ (aujourd'hui par défaut)" }, method: { type: "string", enum: PAYMENT_METHODS }, reference: { type: "string" } } },
  { method: "POST", path: "/invoices/{id}/reminder", scope: "write", tag: "Factures", summary: "Envoie la facture ou une relance par e-mail au client, avec le SMTP ou le Gmail connecté de l'espace.", body: { to: { type: "string", description: "Adresse du destinataire (par défaut : e-mail du client de la facture)" }, message: { type: "string", description: "Phrase personnelle ajoutée au message" }, lang: { type: "string", enum: ["fr", "en"] } } },

  { method: "POST", path: "/messages", scope: "write", tag: "Inbox", summary: "Enregistre un message reçu d'un canal (WhatsApp, e-mail…) : retrouve ou crée le contact par téléphone ou e-mail et range le message dans l'Inbox. Réponse 201 : { contactId, conversationId, contactCreated, needsReview }. Si plusieurs fiches (ou des informations contradictoires) correspondent, le message n'est rattaché à AUCUNE fiche : contactId vaut null et needsReview vaut true ; la conversation attend un humain (onglet « À rapprocher » de l'Inbox), l'Agent ne répond pas et aucun événement message.received n'est émis.", body: { channel: { type: "string", enum: ["WhatsApp", "E-mail", "Téléphone", "Autre"] }, text: { type: "string", required: true }, name: { type: "string" }, phone: { type: "string", description: "Téléphone ou e-mail obligatoire" }, email: { type: "string" }, subject: { type: "string" } } },
  { method: "GET", path: "/contacts/{id}/notes", scope: "read", tag: "Contacts", summary: "Notes et comptes rendus d'échanges du contact (les plus récents d'abord)." },
  { method: "POST", path: "/contacts/{id}/notes", scope: "write", tag: "Contacts", summary: "Ajoute une note ou un compte rendu d'échange au contact.", body: { content: { type: "string", required: true }, authorName: { type: "string", description: "Nom affiché (par défaut : le nom de la clé)" } } },
  { method: "GET", path: "/agent/profile", scope: "read", tag: "Agent", summary: "Fiche entreprise remplie dans « Former votre Agent » : secteur, ton, langues, résumé validé, offres et prix, questions fréquentes. À lire avant de répondre à un client." },
  { method: "GET", path: "/conversations", scope: "read", tag: "Inbox", summary: "Liste des conversations de l'Inbox. contactId vaut null pour une conversation sans fiche (par exemple une conversation à rapprocher).", query: { status: { type: "string", enum: ["open", "resolved"] }, contactId: { type: "string" }, ...page } },
  { method: "GET", path: "/conversations/{id}", scope: "read", tag: "Inbox", summary: "Une conversation et ses messages. contactId vaut null pour une conversation sans fiche (par exemple une conversation à rapprocher)." },
  { method: "POST", path: "/conversations/{id}/messages", scope: "write", tag: "Inbox", summary: "Ajoute un message à une conversation. Avec sendEmail, la réponse est aussi envoyée au contact par e-mail, depuis l'adresse configurée dans Intégrations > E-mail. Sur une conversation sans fiche (contactId null), le message reste une note interne : sendEmail est refusé.", body: { text: { type: "string", required: true }, authorName: { type: "string", description: "Nom affiché (par défaut : le nom de la clé)" }, sendEmail: { type: "boolean", description: "Envoie la réponse au contact par e-mail" } } },
]

export const API_EVENTS = [
  { name: "contact.created", description: "Un contact vient d'être créé." },
  { name: "message.received", description: "Un client a écrit (WhatsApp, e-mail, formulaire…) : conversationId, contactId, channel, text. contactId est toujours renseigné ; l'événement n'est pas émis quand le rapprochement est ambigu (needsReview)." },
  { name: "deal.won", description: "Une opportunité est passée à « Gagnée »." },
  { name: "invoice.sent", description: "Une facture a été marquée comme envoyée." },
  { name: "payment.received", description: "Un paiement a été enregistré." },
  { name: "invoice.paid", description: "Une facture est payée en totalité." },
] as const

const oaType = (f: Field) => (f.type === "array" ? { type: "array", items: { type: "object" } } : f.type === "object" ? { type: "object" } : { type: f.type })

/** Fichier OpenAPI 3 généré à partir de la liste ci-dessus (importable par une plateforme d'agents). */
export function buildOpenApi(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const e of API_ENDPOINTS) {
    const params: unknown[] = [...(e.path.match(/\{(\w+)\}/g) ?? [])].map((m) => ({ name: m.slice(1, -1), in: "path", required: true, schema: { type: "string" } }))
    for (const [name, f] of Object.entries(e.query ?? {})) params.push({ name, in: "query", required: false, description: f.description, schema: { ...oaType(f), ...(f.enum ? { enum: f.enum } : {}) } })
    const op: Record<string, unknown> = {
      tags: [e.tag],
      summary: e.summary,
      operationId: `${e.method.toLowerCase()}_${e.path.replace(/[{}]/g, "").replace(/\//g, "_").replace(/^_/, "")}`,
      parameters: params,
      security: [{ bearerAuth: [] }],
      "x-required-scope": e.scope,
      responses: { "200": { description: "Succès" }, "400": { description: "Données invalides" }, "401": { description: "Clé d'API invalide" }, "403": { description: "Droits insuffisants (clé en lecture seule)" }, "404": { description: "Introuvable" }, "429": { description: "Trop de requêtes" } },
    }
    if (e.body) {
      op.requestBody = {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: Object.entries(e.body).filter(([, f]) => f.required).map(([k]) => k),
              properties: Object.fromEntries(Object.entries(e.body).map(([k, f]) => [k, { ...oaType(f), description: f.description, ...(f.enum ? { enum: f.enum } : {}) }])),
            },
          },
        },
      }
    }
    ;(paths[e.path] ??= {})[e.method.toLowerCase()] = op
  }
  return {
    openapi: "3.0.3",
    info: { title: "API Flowproodz CRM", version: API_VERSION, description: `Accès programmatique à votre espace Flowproodz : contacts, entreprises, opportunités, activités, factures et Inbox. Limite : ${API_RATE_LIMIT_PER_MINUTE} requêtes par minute et par clé.` },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", description: "Clé d'API créée dans Intégrations > API (format fp_…)." } } },
    paths,
  }
}
