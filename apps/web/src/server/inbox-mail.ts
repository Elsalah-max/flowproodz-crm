import { sendOrgMail } from "./mailer"

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Envoie une réponse de l'Inbox au contact, depuis l'adresse e-mail de l'espace (Intégrations > E-mail). */
export async function sendConversationEmail(orgId: string, mail: { to: string; subject: string; content: string; senderName: string; orgName: string }) {
  const subject = /^re\s*:/i.test(mail.subject) ? mail.subject : `Re: ${mail.subject}`
  const signature = [mail.senderName, mail.orgName].filter(Boolean).join("\n")
  const text = `${mail.content}\n\n--\n${signature}`
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#17212b">${esc(mail.content).replace(/\n/g, "<br>")}<p style="margin-top:24px;color:#667085">${esc(signature).replace(/\n/g, "<br>")}</p></div>`
  await sendOrgMail(orgId, { to: mail.to, subject: subject.slice(0, 250), text, html })
}
