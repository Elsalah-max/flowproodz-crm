// Textes légaux (CGU, confidentialité, suppression des données). Les informations de l'éditeur viennent des
// réglages de facturation de l'espace Flowproodz (raison sociale, matricule fiscal, adresse) : rien n'est inventé.
// À faire relire par un juriste avant la commercialisation.

export type LegalInfo = { name: string; taxId: string | null; address: string | null; email: string }
export type LegalBlock = { h: string; p?: string[]; list?: string[]; id?: string }
export type LegalDoc = { title: string; intro: string; blocks: LegalBlock[] }
export const LEGAL_UPDATED = "2026-11-10"

// Forme juridique et capital social : faits fixes des statuts (SOCIETE PROODZ, SUARL, capital 1 000 TND),
// affichés uniquement une fois que la raison sociale exacte est réglée (jamais attachés à un nom par défaut non confirmé).
// Article 3 des statuts : la dénomination doit toujours être suivie de la forme juridique et du capital social.
const LEGAL_FORM = { fr: "Société Unipersonnelle à Responsabilité Limitée (SUARL) au capital de 1 000 dinars tunisiens", en: "Single-Member Limited Liability Company (SUARL) with a share capital of 1,000 Tunisian dinars" }

const editor = (i: LegalInfo, fr: boolean) =>
  [
    `${fr ? "Éditeur" : "Publisher"} : ${i.name}`,
    i.name.trim().toUpperCase() === "SOCIETE PROODZ" ? (fr ? `Forme juridique : ${LEGAL_FORM.fr}` : `Legal form: ${LEGAL_FORM.en}`) : null,
    i.taxId ? `${fr ? "Matricule fiscal" : "Tax ID"} : ${i.taxId}` : null,
    i.address ? `${fr ? "Adresse" : "Address"} : ${i.address}` : null,
    `${fr ? "Contact" : "Contact"} : ${i.email}`,
  ].filter((x): x is string => !!x)

export function terms(i: LegalInfo, lang: "fr" | "en"): LegalDoc {
  if (lang === "en")
    return {
      title: "Terms of service",
      intro: `These terms govern the use of Flowproodz CRM, an online customer relationship management service published by ${i.name}. By creating an account or using the service, you accept them.`,
      blocks: [
        { h: "1. Publisher", list: editor(i, false) },
        { h: "2. The service", p: ["Flowproodz CRM lets a business manage its contacts, leads, sales, tasks, messages (email, WhatsApp, Messenger, Instagram), quotes, invoices, payments and reports. The « Agent » plan adds an artificial-intelligence assistant."] },
        { h: "3. Account and security", p: ["Accounts are created by invitation. You are responsible for your password and for the people you invite to your workspace. We recommend turning on two-factor authentication. Tell us immediately about any unauthorised use."] },
        { h: "4. Subscription, price and payment", p: ["The plan, price and duration are those agreed when your access was opened (Essential or Agent plan). Payment is made in advance, by bank transfer, cash, cheque or online (Konnect). Without payment, a grace period applies, then access is suspended; your data is kept and access reopens as soon as payment is received."] },
        { h: "5. Your data and your clients' data", p: ["You remain the owner of the data you enter or import. For the personal data of your contacts, you are the data controller and we act as a processor: we process it only to provide the service, on your instructions.", "You undertake to collect this data lawfully, to inform your contacts and to respect their rights, in accordance with Organic Law No. 2004-63 of 27 July 2004 on the protection of personal data."] },
        { h: "6. Acceptable use", list: ["No spam or unsolicited mass messages.", "No illegal, misleading or offensive content.", "No attempt to access other workspaces, bypass limits or overload the service.", "Respect the terms of the platforms you connect (Meta, Google, Konnect…)."] },
        { h: "7. The Agent (artificial intelligence)", p: ["The Agent generates answers automatically from the information you provide. They may contain errors: you choose its level of autonomy (manual, after approval, automatic) and remain responsible for messages sent to your clients. The Agent never sends invoices or deletes data on its own. A monthly usage limit applies to each workspace."] },
        { h: "8. Third-party services", p: ["Some features rely on third-party services (hosting, email, Meta, Google, Konnect, OpenAI for the Agent). Their availability and their own terms are beyond our control."] },
        { h: "9. Availability", p: ["We do our best to keep the service available and to back up data, without guaranteeing uninterrupted operation. Maintenance may be carried out, preferably outside working hours."] },
        { h: "10. Liability", p: ["Our liability is limited to direct damage and, in any event, to the amounts paid for the last twelve months of subscription. We are not liable for indirect damage (loss of turnover, clients or data caused by misuse)."] },
        { h: "11. End of contract and your data", p: ["You can stop at any time. Before leaving, you can export all your data (Settings > Data). After the end of the subscription, data is kept for a limited time, then deleted on request or at the end of the retention period."] },
        { h: "12. Changes", p: ["These terms may change. You will be informed of any significant change before it applies."] },
        { h: "13. Applicable law", p: ["These terms are governed by Tunisian law. In the event of a dispute, and failing an amicable solution, the courts of Tunis have jurisdiction."] },
      ],
    }
  return {
    title: "Conditions générales d'utilisation",
    intro: `Ces conditions encadrent l'utilisation de Flowproodz CRM, service en ligne de gestion de la relation client édité par ${i.name}. En créant un compte ou en utilisant le service, vous les acceptez.`,
    blocks: [
      { h: "1. Éditeur", list: editor(i, true) },
      { h: "2. Le service", p: ["Flowproodz CRM permet à une entreprise de gérer ses contacts, prospects, ventes, tâches, messages (e-mail, WhatsApp, Messenger, Instagram), devis, factures, paiements et rapports. Le pack « Agent » ajoute un assistant d'intelligence artificielle."] },
      { h: "3. Compte et sécurité", p: ["Les comptes sont créés sur invitation. Vous êtes responsable de votre mot de passe et des personnes que vous invitez dans votre espace. Nous vous recommandons d'activer la double authentification. Signalez-nous immédiatement toute utilisation non autorisée."] },
      { h: "4. Abonnement, prix et paiement", p: ["Le pack, le prix et la durée sont ceux convenus à l'ouverture de votre accès (pack Essentiel ou pack Agent). Le paiement se fait d'avance, par virement, espèces, chèque ou en ligne (Konnect). À défaut de paiement, un délai de grâce s'applique, puis l'accès est suspendu ; vos données sont conservées et l'accès est rouvert dès le paiement reçu."] },
      { h: "5. Vos données et celles de vos clients", p: ["Vous restez propriétaire des données que vous saisissez ou importez. Pour les données personnelles de vos contacts, vous êtes responsable du traitement et nous agissons comme sous-traitant : nous les traitons uniquement pour fournir le service, selon vos instructions.", "Vous vous engagez à collecter ces données de façon licite, à informer vos contacts et à respecter leurs droits, conformément à la loi organique n° 2004-63 du 27 juillet 2004 portant sur la protection des données à caractère personnel."] },
      { h: "6. Utilisation acceptable", list: ["Pas de spam ni d'envois massifs non sollicités.", "Pas de contenu illégal, trompeur ou injurieux.", "Pas de tentative d'accès aux autres espaces, de contournement des limites ou de surcharge du service.", "Respect des conditions des plateformes que vous connectez (Meta, Google, Konnect…)."] },
      { h: "7. L'Agent (intelligence artificielle)", p: ["L'Agent rédige des réponses automatiquement à partir des informations que vous lui fournissez. Elles peuvent comporter des erreurs : vous choisissez son niveau d'autonomie (manuel, après validation, automatique) et restez responsable des messages envoyés à vos clients. L'Agent n'envoie jamais de facture et ne supprime aucune donnée de lui-même. Une limite mensuelle d'utilisation s'applique à chaque espace."] },
      { h: "8. Services tiers", p: ["Certaines fonctions reposent sur des services tiers (hébergement, e-mail, Meta, Google, Konnect, OpenAI pour l'Agent). Leur disponibilité et leurs propres conditions ne dépendent pas de nous."] },
      { h: "9. Disponibilité", p: ["Nous faisons notre possible pour que le service soit disponible et que les données soient sauvegardées, sans garantir un fonctionnement ininterrompu. Des maintenances peuvent avoir lieu, de préférence en dehors des heures ouvrées."] },
      { h: "10. Responsabilité", p: ["Notre responsabilité est limitée aux dommages directs et, en tout état de cause, aux sommes payées pour les douze derniers mois d'abonnement. Nous ne répondons pas des dommages indirects (perte de chiffre d'affaires, de clients, ou de données due à une mauvaise utilisation)."] },
      { h: "11. Fin du contrat et vos données", p: ["Vous pouvez arrêter à tout moment. Avant de partir, vous pouvez exporter toutes vos données (Paramètres > Données). Après la fin de l'abonnement, les données sont conservées pendant une durée limitée, puis supprimées sur demande ou à la fin de la durée de conservation."] },
      { h: "12. Modifications", p: ["Ces conditions peuvent évoluer. Vous serez informé de tout changement important avant son entrée en vigueur."] },
      { h: "13. Droit applicable", p: ["Ces conditions sont soumises au droit tunisien. En cas de litige, et à défaut de solution amiable, les tribunaux de Tunis sont compétents."] },
    ],
  }
}

export function privacy(i: LegalInfo, lang: "fr" | "en"): LegalDoc {
  if (lang === "en")
    return {
      title: "Privacy policy",
      intro: `This policy explains which personal data Flowproodz CRM processes, why, and what your rights are, in accordance with Tunisian Organic Law No. 2004-63 of 27 July 2004 on the protection of personal data.`,
      blocks: [
        { h: "1. Who is responsible", list: editor(i, false) },
        { h: "2. Data we process", list: ["Account: name, email, password (stored hashed), language, two-factor settings.", "Workspace: company name, currency, plan, billing details.", "Data you enter in the CRM: contacts, companies, sales, tasks, notes, messages, quotes, invoices, payments, Agent profile and documents.", "Technical data: sign-in and activity log (date, action, IP address), strictly necessary cookies."] },
        { h: "3. Why", list: ["Provide and secure the service (accounts, sign-in, two-factor authentication, activity log).", "Bill subscriptions and manage payments.", "Send service emails (invitation, password reset, reminders you have turned on).", "Improve the service from anonymised statistics."] },
        { h: "4. Data of your contacts", p: ["For the data of your own contacts and clients, your company is the data controller; we only act as a processor, on your instructions, to provide the service."] },
        { h: "5. Who receives the data", p: ["Your data is never sold. It is only shared with the providers needed to run the service: hosting and database, email sending, Meta (WhatsApp, Messenger, Instagram) and Google when you connect them, Konnect for online payments, OpenAI for the Agent (pack Agent) — only the information needed for each request. These providers may be located outside Tunisia; transfers are made in accordance with Law No. 2004-63 and the requirements of the INPDP."] },
        { h: "6. How long", p: ["Data is kept for the duration of the subscription, then for a limited period after its end (to let you come back or export it), and deleted on request. Accounting documents (invoices) are kept for the legal period. The activity log is kept for 12 months."] },
        { h: "7. Security", p: ["Encrypted connections (HTTPS), hashed passwords, encrypted integration keys, separation of workspaces, two-factor authentication, activity log and regular backups."] },
        { h: "8. Cookies", p: ["We only use cookies needed for sign-in and security. Audience measurement (Google Analytics) on the public website is only enabled with your consent."] },
        { h: "9. Your rights", p: [`You can access, correct or delete your data and object to its processing, by writing to ${i.email}. We reply within one month. You can also contact the Instance Nationale de Protection des Données Personnelles (INPDP, www.inpdp.nat.tn).`] },
        { h: "10. Changes", p: ["This policy may change; the date of the last update is shown at the top of this page."] },
      ],
    }
  return {
    title: "Politique de confidentialité",
    intro: `Cette politique explique quelles données personnelles Flowproodz CRM traite, pourquoi, et quels sont vos droits, conformément à la loi organique tunisienne n° 2004-63 du 27 juillet 2004 portant sur la protection des données à caractère personnel.`,
    blocks: [
      { h: "1. Responsable", list: editor(i, true) },
      { h: "2. Données traitées", list: ["Compte : nom, e-mail, mot de passe (enregistré sous forme chiffrée), langue, réglages de double authentification.", "Espace : nom de l'entreprise, monnaie, pack, coordonnées de facturation.", "Données saisies dans le CRM : contacts, entreprises, ventes, tâches, notes, messages, devis, factures, paiements, fiche et documents de l'Agent.", "Données techniques : journal des connexions et des actions (date, action, adresse IP), cookies strictement nécessaires."] },
      { h: "3. Pourquoi", list: ["Fournir et sécuriser le service (comptes, connexion, double authentification, journal des actions).", "Facturer les abonnements et gérer les paiements.", "Envoyer les e-mails du service (invitation, mot de passe oublié, rappels que vous avez activés).", "Améliorer le service à partir de statistiques anonymes."] },
      { h: "4. Les données de vos contacts", p: ["Pour les données de vos propres contacts et clients, votre entreprise est responsable du traitement ; nous agissons seulement comme sous-traitant, selon vos instructions, pour fournir le service."] },
      { h: "5. Destinataires", p: ["Vos données ne sont jamais vendues. Elles ne sont partagées qu'avec les prestataires nécessaires au service : hébergement et base de données, envoi d'e-mails, Meta (WhatsApp, Messenger, Instagram) et Google lorsque vous les connectez, Konnect pour les paiements en ligne, OpenAI pour l'Agent (pack Agent) — uniquement les informations utiles à chaque demande. Ces prestataires peuvent être situés hors de Tunisie ; les transferts se font conformément à la loi n° 2004-63 et aux exigences de l'INPDP."] },
      { h: "6. Durée de conservation", p: ["Les données sont conservées pendant l'abonnement, puis pendant une durée limitée après sa fin (pour vous permettre de revenir ou de les exporter), et supprimées sur demande. Les pièces comptables (factures) sont conservées pendant la durée légale. Le journal des actions est conservé 12 mois."] },
      { h: "7. Sécurité", p: ["Connexions chiffrées (HTTPS), mots de passe chiffrés, clés d'intégration chiffrées, séparation des espaces, double authentification, journal des actions et sauvegardes régulières."] },
      { h: "8. Cookies", p: ["Nous n'utilisons que les cookies nécessaires à la connexion et à la sécurité. La mesure d'audience (Google Analytics) du site public n'est activée qu'avec votre accord."] },
      { h: "9. Vos droits", p: [`Vous pouvez accéder à vos données, les rectifier, les faire supprimer et vous opposer à leur traitement, en écrivant à ${i.email}. Nous répondons dans un délai d'un mois. Vous pouvez aussi saisir l'Instance Nationale de Protection des Données Personnelles (INPDP, www.inpdp.nat.tn).`] },
      { h: "10. Modifications", p: ["Cette politique peut évoluer ; la date de dernière mise à jour figure en haut de cette page."] },
    ],
  }
}

export function deletion(i: LegalInfo, lang: "fr" | "en"): LegalDoc {
  if (lang === "en")
    return {
      title: "Deleting your data",
      intro: "How to have your data deleted, including data received from Facebook, Instagram or WhatsApp.",
      blocks: [
        { h: "You are a Flowproodz CRM customer", list: ["Export your data first if you want to keep it (Settings > Data).", `Send a deletion request to ${i.email} from your account's email address.`, "Your workspace and its data are deleted within 30 days; you receive a confirmation."] },
        { h: "Disconnecting Facebook, Instagram or WhatsApp", list: ["In the CRM: Integrations > Facebook (or Instagram, WhatsApp) > Disconnect. The access token is deleted immediately.", "On Facebook: Settings > Security and login > Business integrations > remove Flowproodz."] },
        { h: "You wrote to a business that uses Flowproodz", p: ["Your messages belong to that business, which is the data controller: contact it directly to exercise your rights. You can also write to us and we will forward your request."] },
      ],
    }
  return {
    title: "Suppression de vos données",
    intro: "Comment faire supprimer vos données, y compris celles reçues de Facebook, Instagram ou WhatsApp.",
    blocks: [
      { h: "Vous êtes client de Flowproodz CRM", list: ["Exportez d'abord vos données si vous voulez les garder (Paramètres > Données).", `Envoyez une demande de suppression à ${i.email} depuis l'adresse e-mail de votre compte.`, "Votre espace et ses données sont supprimés sous 30 jours ; vous recevez une confirmation."] },
      { h: "Déconnecter Facebook, Instagram ou WhatsApp", list: ["Dans le CRM : Intégrations > Facebook (ou Instagram, WhatsApp) > Déconnecter. Le jeton d'accès est supprimé immédiatement.", "Sur Facebook : Paramètres > Sécurité et connexion > Intégrations professionnelles > retirer Flowproodz."] },
      { h: "Vous avez écrit à une entreprise qui utilise Flowproodz", p: ["Vos messages appartiennent à cette entreprise, responsable du traitement : contactez-la directement pour exercer vos droits. Vous pouvez aussi nous écrire et nous lui transmettrons votre demande."] },
    ],
  }
}
