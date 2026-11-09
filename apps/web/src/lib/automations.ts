// Automatisations e-mail : types, modèles par défaut et remplacement des variables.
// Module pur (partagé entre le navigateur et le serveur).

export const AUTOMATION_KINDS = ["lead_welcome", "lead_followup", "message_autoreply", "deal_won"] as const
export type AutomationKind = (typeof AUTOMATION_KINDS)[number]

/** Types qui concernent les nouveaux prospects (option « aussi ceux saisis à la main »). */
export const LEAD_KINDS: readonly AutomationKind[] = ["lead_welcome", "lead_followup"]

/** Origines « automatiques » d'un prospect : formulaire du site, publicité Facebook / Instagram, API. */
export const AUTO_ORIGINS = ["form", "meta", "api"] as const

export const VARIABLES = ["prenom", "nom", "entreprise"] as const

type Template = { subject: string; body: string }

export const DEFAULT_TEMPLATES: Record<"fr" | "en", Record<AutomationKind, Template>> = {
  fr: {
    lead_welcome: {
      subject: "Merci pour votre demande, {prenom}",
      body: "Bonjour {prenom},\n\nMerci pour votre demande ! Nous l'avons bien reçue et nous revenons vers vous très vite.\n\nÀ très bientôt,\n{entreprise}",
    },
    lead_followup: {
      subject: "{prenom}, pouvons-nous vous aider ?",
      body: "Bonjour {prenom},\n\nNous revenons vers vous suite à votre demande. Êtes-vous toujours intéressé(e) ?\nRépondez simplement à cet e-mail, nous serons ravis de vous aider.\n\nBien cordialement,\n{entreprise}",
    },
    message_autoreply: {
      subject: "Nous avons bien reçu votre message",
      body: "Bonjour {prenom},\n\nMerci pour votre message. Nous l'avons bien reçu et un membre de notre équipe vous répond au plus vite.\n\n{entreprise}",
    },
    deal_won: {
      subject: "Merci pour votre confiance, {prenom} !",
      body: "Bonjour {prenom},\n\nMerci pour votre confiance ! Nous sommes ravis de travailler avec vous et nous vous contactons très vite pour la suite.\n\nÀ très bientôt,\n{entreprise}",
    },
  },
  en: {
    lead_welcome: {
      subject: "Thank you for your request, {prenom}",
      body: "Hello {prenom},\n\nThank you for your request! We have received it and will get back to you very soon.\n\nSpeak soon,\n{entreprise}",
    },
    lead_followup: {
      subject: "{prenom}, can we help?",
      body: "Hello {prenom},\n\nWe are following up on your request. Are you still interested?\nSimply reply to this email, we will be happy to help.\n\nKind regards,\n{entreprise}",
    },
    message_autoreply: {
      subject: "We have received your message",
      body: "Hello {prenom},\n\nThank you for your message. We have received it and a member of our team will reply as soon as possible.\n\n{entreprise}",
    },
    deal_won: {
      subject: "Thank you for your trust, {prenom}!",
      body: "Hello {prenom},\n\nThank you for your trust! We are delighted to work with you and will contact you very soon about the next steps.\n\nSpeak soon,\n{entreprise}",
    },
  },
}

export type TemplateVars = { prenom: string; nom: string; entreprise: string }

/** Remplace {prenom}, {nom}, {entreprise} (accents et majuscules tolérés : {Prénom}). */
export function renderTemplate(text: string, vars: TemplateVars) {
  return text.replace(/\{\s*([^{}\s]+)\s*\}/g, (all, raw: string) => {
    const key = raw
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
    return key in vars ? vars[key as keyof TemplateVars] : all
  })
}
