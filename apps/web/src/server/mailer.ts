import { getRequestHeaders } from "@tanstack/react-start/server"
import { eq } from "drizzle-orm"
import nodemailer from "nodemailer"
import { db } from "@/db"
import { integrationEmail } from "@/db/schema"
import { decryptSecret } from "./crypto"
import { sendViaGmail } from "./gmail-oauth"

/** Envoie un e-mail avec les réglages SMTP de l'espace (Intégrations > E-mail). */
export async function sendOrgMail(orgId: string, mail: { to: string; subject: string; text: string; html?: string }) {
  const [cfg] = await db.select().from(integrationEmail).where(eq(integrationEmail.organizationId, orgId)).limit(1)
  if (!cfg) throw new Error("L'envoi d'e-mails n'est pas configuré. Ouvrez Intégrations > E-mail.")
  if (cfg.provider === "gmail") return sendViaGmail(cfg, mail)
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.username ? { user: cfg.username, pass: cfg.passwordEnc ? decryptSecret(cfg.passwordEnc) : "" } : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
  })
  try {
    await transport.sendMail({
      from: cfg.fromName ? `"${cfg.fromName.replace(/"/g, "")}" <${cfg.fromEmail}>` : cfg.fromEmail,
      replyTo: cfg.fromEmail,
      ...mail,
    })
  } catch (e) {
    throw new Error(`Envoi impossible : ${e instanceof Error ? e.message.slice(0, 200) : "erreur"}`)
  }
}

/** Adresse publique de l'application (liens dans les e-mails). */
export function publicBaseUrl() {
  const env = process.env.BETTER_AUTH_URL?.replace(/\/$/, "")
  if (env) return env
  const h = getRequestHeaders()
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost"
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")
  return `${proto}://${host}`
}
