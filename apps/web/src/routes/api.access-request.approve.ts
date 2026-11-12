import { createFileRoute } from "@tanstack/react-router"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { signupInvite, user } from "@/db/schema"
import { verifyAccessRequest } from "@/server/auth"
import { inviteMail, sendPlatformMail } from "@/server/platform-mail"

// Lien envoyé à Flowproodz par e-mail quand une inscription est refusée (voir auth.ts :
// notifyAccessRequest). Le GET affiche une page de confirmation (évite qu'un lien pré-chargé
// par un client mail déclenche l'accès tout seul) ; le POST, sur ce même lien, l'active vraiment.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const page = (title: string, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
  <style>body{font-family:Arial,sans-serif;max-width:480px;margin:60px auto;padding:0 20px;color:#17212B}
  button{background:#FC5F00;color:#17212B;border:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:15px;cursor:pointer}
  dl{line-height:1.6}dt{color:#666;font-size:13px}dd{margin:0 0 8px}</style></head>
  <body><h2>${esc(title)}</h2>${body}</body></html>`

function readParams(url: URL) {
  const email = url.searchParams.get("email") ?? ""
  const name = url.searchParams.get("name") ?? ""
  const org = url.searchParams.get("org") ?? ""
  const sig = url.searchParams.get("sig") ?? ""
  return { email, name, org, sig, valid: !!email && !!sig && verifyAccessRequest(email, name, org, sig) }
}

export const Route = createFileRoute("/api/access-request/approve")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const { email, name, org, valid } = readParams(url)
        if (!valid) return new Response(page("Lien invalide", "<p>Ce lien de demande d'accès n'est plus valable.</p>"), { status: 400, headers: { "content-type": "text/html; charset=utf-8" } })
        const html = page(
          "Donner l'accès ?",
          `<dl><dt>Nom</dt><dd>${esc(name)}</dd><dt>E-mail</dt><dd>${esc(email)}</dd><dt>Entreprise</dt><dd>${esc(org)}</dd></dl>
          <p>Abonnement Essentiel, 12 mois. Un e-mail d'invitation sera envoyé automatiquement.</p>
          <form method="post" action="/api/access-request/approve?${esc(url.searchParams.toString())}"><button type="submit">Confirmer l'accès</button></form>`,
        )
        return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })
      },
      POST: async ({ request }) => {
        const url = new URL(request.url)
        const { email, org, valid } = readParams(url)
        if (!valid) return new Response(page("Lien invalide", "<p>Ce lien de demande d'accès n'est plus valable.</p>"), { status: 400, headers: { "content-type": "text/html; charset=utf-8" } })
        const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1)
        if (existing) return new Response(page("Déjà inscrit", `<p>${esc(email)} a déjà un compte Flowproodz.</p>`), { headers: { "content-type": "text/html; charset=utf-8" } })
        await db
          .insert(signupInvite)
          .values({ email, note: `Demande automatique (${org})`, months: 12, plan: "essentiel" })
          .onConflictDoNothing()
        const { sent } = await sendPlatformMail({ to: email, ...inviteMail() })
        if (sent) await db.update(signupInvite).set({ emailSentAt: new Date() }).where(eq(signupInvite.email, email))
        return new Response(
          page("Accès donné", `<p><strong>${esc(email)}</strong> peut maintenant créer son compte. ${sent ? "Un e-mail d'invitation lui a été envoyé." : "L'envoi de l'e-mail a échoué, prévenez-le directement."}</p>`),
          { headers: { "content-type": "text/html; charset=utf-8" } },
        )
      },
    },
  },
})
