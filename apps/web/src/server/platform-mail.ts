// E-mails envoyés par Flowproodz lui-même (invitation, bienvenue, mot de passe, abonnement),
// avec le compte SMTP de la plateforme (variables SMTP_*), distinct de l'e-mail de chaque espace client.
import nodemailer from "nodemailer"

const env = (k: string) => process.env[k]?.trim() || undefined

export const platformMailEnabled = () => !!(env("SMTP_USER") && env("SMTP_PASS"))
export const contactEmail = () => env("CONTACT_EMAIL") ?? "contact@proodz.com"
export const appUrl = () => (env("BETTER_AUTH_URL") ?? "http://localhost:3000").replace(/\/$/, "")

/** N'échoue jamais : renvoie { sent: false, error } si l'envoi est impossible ou non configuré. */
export async function sendPlatformMail(mail: { to: string; subject: string; text: string; html: string }): Promise<{ sent: boolean; error?: string }> {
  if (!platformMailEnabled()) return { sent: false, error: "SMTP non configuré" }
  const port = Number(env("SMTP_PORT") ?? 465)
  const transport = nodemailer.createTransport({
    host: env("SMTP_HOST") ?? "smtp.gmail.com",
    port,
    secure: (env("SMTP_SECURE") ?? (port === 465 ? "true" : "false")) === "true",
    auth: { user: env("SMTP_USER")!, pass: env("SMTP_PASS")! },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
  })
  try {
    await transport.sendMail({ from: env("MAIL_FROM") ?? `"Flowproodz" <${env("SMTP_USER")}>`, replyTo: contactEmail(), ...mail })
    return { sent: true }
  } catch (e) {
    const error = e instanceof Error ? e.message.slice(0, 200) : "erreur"
    console.error("[platform-mail]", error)
    return { sent: false, error }
  }
}

// ---------- modèles (français, puis anglais) ----------
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const fmtFr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })
const fmtEn = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })

type Part = { title: string; lines: string[]; button?: { label: string; url: string } }

function render(subject: string, fr: Part, en: Part) {
  const block = (p: Part) =>
    `<h2 style="margin:0 0 12px;font-size:18px">${esc(p.title)}</h2>` +
    p.lines.map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join("") +
    (p.button
      ? `<p style="margin:16px 0"><a href="${esc(p.button.url)}" style="display:inline-block;background:#FC5F00;color:#17212B;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${esc(p.button.label)}</a></p>`
      : "")
  const html =
    `<div style="font-family:Arial,sans-serif;color:#17212B;line-height:1.5;max-width:560px">` +
    block(fr) +
    `<hr style="border:none;border-top:1px solid #e5e5e5;margin:24px 0">` +
    `<div style="color:#555">${block(en)}</div>` +
    `<p style="margin-top:24px;font-size:12px;color:#888">Flowproodz · ${esc(contactEmail())}</p></div>`
  const textOf = (p: Part) => [p.title, "", ...p.lines, ...(p.button ? ["", `${p.button.label} : ${p.button.url}`] : [])].join("\n")
  return { subject, html, text: `${textOf(fr)}\n\n---\n\n${textOf(en)}\n\nFlowproodz · ${contactEmail()}` }
}

export function inviteMail() {
  const url = `${appUrl()}/signup`
  return render(
    "Votre accès Flowproodz est prêt / Your Flowproodz access is ready",
    {
      title: "Votre accès Flowproodz est prêt",
      lines: ["Bonjour,", "Votre espace CRM Flowproodz vous attend. Créez votre compte avec cette adresse e-mail et choisissez votre mot de passe."],
      button: { label: "Créer mon compte", url },
    },
    {
      title: "Your Flowproodz access is ready",
      lines: ["Hello,", "Your Flowproodz CRM workspace is waiting for you. Create your account with this email address and choose your password."],
      button: { label: "Create my account", url },
    },
  )
}

export function welcomeMail(name: string, paidUntil: string | null) {
  const url = `${appUrl()}/login`
  const untilFr = paidUntil ? [`Votre abonnement est actif jusqu'au ${fmtFr(paidUntil)}.`] : []
  const untilEn = paidUntil ? [`Your subscription is active until ${fmtEn(paidUntil)}.`] : []
  return render(
    "Bienvenue sur Flowproodz / Welcome to Flowproodz",
    {
      title: `Bienvenue ${name} !`,
      lines: [
        "Votre compte Flowproodz est créé.",
        ...untilFr,
        "Pour bien démarrer : 1) ajoutez vos premiers prospects, 2) créez une opportunité pour chaque affaire en cours, 3) invitez votre équipe dans « Équipe ».",
      ],
      button: { label: "Ouvrir mon CRM", url },
    },
    {
      title: `Welcome ${name}!`,
      lines: [
        "Your Flowproodz account is ready.",
        ...untilEn,
        "To get started: 1) add your first leads, 2) create a deal for each ongoing opportunity, 3) invite your team in “Team”.",
      ],
      button: { label: "Open my CRM", url },
    },
  )
}

export function resetMail(url: string) {
  return render(
    "Réinitialisation de votre mot de passe / Reset your password",
    {
      title: "Choisissez un nouveau mot de passe",
      lines: ["Vous avez demandé à changer votre mot de passe Flowproodz. Ce lien est valable 1 heure.", "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe reste inchangé."],
      button: { label: "Choisir un nouveau mot de passe", url },
    },
    {
      title: "Choose a new password",
      lines: ["You asked to change your Flowproodz password. This link is valid for 1 hour.", "If you did not request this, ignore this email: your password stays the same."],
      button: { label: "Choose a new password", url },
    },
  )
}

export function subscriptionMail(stage: "pre" | "due" | "suspended", org: string, paidUntil: string, cutoff: string, graceDays = 2) {
  const daysFr = graceDays === 1 ? "1 jour" : `${graceDays} jours`
  const daysEn = graceDays === 1 ? "1 day" : `${graceDays} days`
  const contact = contactEmail()
  if (stage === "pre")
    return render(
      `Votre abonnement Flowproodz se termine le ${fmtFr(paidUntil)}`,
      { title: "Votre abonnement arrive à échéance", lines: [`L'abonnement Flowproodz de ${org} se termine le ${fmtFr(paidUntil)}.`, `Pour continuer sans interruption, réglez votre renouvellement avant cette date. Pour toute question : ${contact}.`] },
      { title: "Your subscription is ending soon", lines: [`The Flowproodz subscription of ${org} ends on ${fmtEn(paidUntil)}.`, `To continue without interruption, renew before that date. Any question: ${contact}.`] },
    )
  if (stage === "due")
    return render(
      `Paiement attendu : accès suspendu le ${fmtFr(cutoff)}`,
      { title: "Votre abonnement est arrivé à échéance", lines: [`L'abonnement Flowproodz de ${org} s'est terminé le ${fmtFr(paidUntil)}.`, `Vous avez ${daysFr} pour régler votre renouvellement. Sans paiement, votre accès sera suspendu le ${fmtFr(cutoff)}.`, `Vos données sont conservées. Pour payer ou poser une question : ${contact}.`] },
      { title: "Your subscription has ended", lines: [`The Flowproodz subscription of ${org} ended on ${fmtEn(paidUntil)}.`, `You have ${daysEn} to renew. Without payment, your access will be suspended on ${fmtEn(cutoff)}.`, `Your data is kept. To pay or ask a question: ${contact}.`] },
    )
  return render(
    "Votre accès Flowproodz est suspendu / Your Flowproodz access is suspended",
    { title: "Votre accès est suspendu", lines: [`L'accès de ${org} au CRM Flowproodz est suspendu faute de paiement.`, `Vos données sont conservées : contactez-nous à ${contact} pour réactiver votre compte.`] },
    { title: "Your access is suspended", lines: [`The access of ${org} to the Flowproodz CRM is suspended for lack of payment.`, `Your data is kept: contact us at ${contact} to reactivate your account.`] },
  )
}
