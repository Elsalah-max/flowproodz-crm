// Passerelles de paiement tunisiennes en plus de Konnect : Flouci et ClicToPay. Appels HTTP seulement (aucun accès base).
//
// Flouci (docs.flouci.com) : POST /api/v2/generate_payment (en-tête « Authorization: Bearer PUBLIC:PRIVATE », montant en millimes, en texte),
//   puis GET /api/v2/verify_payment/{payment_id} : payé seulement si success = true ET result.status = "SUCCESS".
// ClicToPay (SMT, passerelle BPC) : register.do puis getOrderStatusExtended.do sur https://ipay.clictopay.com/payment/rest/
//   (test : https://test.clictopay.com/payment/rest/), identifiants marchand userName / password, montant en millimes, devise 788 (TND).
//   Payé seulement si orderStatus vaut 1 ou 2 (règle de la passerelle BPC ; un paiement en une étape vaut 2).
//   Banque Zitouna (Zitoun@Pay) et les autres banques tunisiennes passent par ClicToPay : le commerçant reçoit ces identifiants de sa banque.

export type GatewayConfig = { publicKey: string; secret: string; sandbox: boolean }
export class GatewayError extends Error {}

/** Résultat commun d'une vérification : payé ou non, et le montant réellement payé en millimes (0 si inconnu). */
export type GatewayStatus = { paid: boolean; amountMinor: number; failed: boolean }

const TIMEOUT = 15_000

// ---------- Flouci ----------
const flouciBase = () => (process.env.FLOUCI_API_BASE ?? "https://developers.flouci.com").replace(/\/$/, "")

export async function flouciCreate(cfg: GatewayConfig, p: { amountMinor: number; successUrl: string; failUrl: string; webhookUrl: string; trackingId: string }) {
  const res = await fetch(`${flouciBase()}/api/v2/generate_payment`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.publicKey}:${cfg.secret}`, "content-type": "application/json" },
    body: JSON.stringify({
      amount: String(p.amountMinor),
      success_link: p.successUrl,
      fail_link: p.failUrl,
      webhook: p.webhookUrl,
      developer_tracking_id: p.trackingId,
      session_timeout_secs: 1800,
      accept_card: true,
    }),
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const json = (await res.json().catch(() => ({}))) as { result?: { success?: boolean; payment_id?: string; link?: string; message?: string } }
  if (res.status === 401 || res.status === 403) throw new GatewayError("Clés Flouci refusées : vérifiez le jeton public et le jeton privé dans Intégrations > Paiement en ligne.")
  const r = json.result
  if (!res.ok || !r?.success || !r.payment_id || !r.link) throw new GatewayError(`Flouci n'a pas pu créer le paiement${r?.message ? ` : ${r.message}` : ""}.`)
  return { ref: r.payment_id, payUrl: r.link }
}

export async function flouciStatus(cfg: GatewayConfig, ref: string): Promise<GatewayStatus> {
  const res = await fetch(`${flouciBase()}/api/v2/verify_payment/${encodeURIComponent(ref)}`, {
    headers: { authorization: `Bearer ${cfg.publicKey}:${cfg.secret}` },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; result?: { status?: string; amount?: number } }
  if (!res.ok) throw new GatewayError(`Flouci ne répond pas (HTTP ${res.status}).`)
  const status = json.result?.status ?? ""
  return { paid: json.success === true && status === "SUCCESS", amountMinor: Number(json.result?.amount ?? 0) || 0, failed: status === "FAILURE" || status === "EXPIRED" }
}

// ---------- ClicToPay ----------
const clictopayBase = (sandbox: boolean) =>
  (process.env.CLICTOPAY_API_BASE ?? (sandbox ? "https://test.clictopay.com/payment/rest" : "https://ipay.clictopay.com/payment/rest")).replace(/\/$/, "")

/** Appel ClicToPay : POST, paramètres dans le corps (jamais dans l'adresse, pour que le mot de passe n'apparaisse dans aucun journal). */
async function clictopay(cfg: GatewayConfig, method: string, params: Record<string, string>) {
  const res = await fetch(`${clictopayBase(cfg.sandbox)}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ userName: cfg.publicKey, password: cfg.secret, ...params }).toString(),
    signal: AbortSignal.timeout(TIMEOUT),
  })
  if (!res.ok) throw new GatewayError(`ClicToPay ne répond pas (HTTP ${res.status}).`)
  return (await res.json().catch(() => ({}))) as Record<string, unknown>
}

/** Code d'erreur de ClicToPay : 0, absent ou vide = pas d'erreur. */
const ctpError = (j: Record<string, unknown>) => {
  const code = String(j.errorCode ?? "0").trim()
  return code && code !== "0" ? String(j.errorMessage ?? `erreur ${code}`) : null
}

export async function clictopayCreate(cfg: GatewayConfig, p: { amountMinor: number; orderNumber: string; returnUrl: string; failUrl: string; description: string }) {
  const j = await clictopay(cfg, "register.do", {
    orderNumber: p.orderNumber.slice(0, 32),
    amount: String(p.amountMinor),
    currency: "788",
    returnUrl: p.returnUrl,
    failUrl: p.failUrl,
    description: p.description.slice(0, 200),
    language: "fr",
  })
  const err = ctpError(j)
  if (err) throw new GatewayError(/auth|password|access|login|identif/i.test(err) ? "Identifiants ClicToPay refusés : vérifiez l'identifiant et le mot de passe marchand." : `ClicToPay n'a pas pu créer le paiement : ${err}.`)
  const ref = String(j.orderId ?? "")
  const payUrl = String(j.formUrl ?? "")
  if (!ref || !/^https:\/\//.test(payUrl)) throw new GatewayError("ClicToPay n'a pas renvoyé de page de paiement.")
  return { ref, payUrl }
}

export async function clictopayStatus(cfg: GatewayConfig, ref: string): Promise<GatewayStatus> {
  const j = await clictopay(cfg, "getOrderStatusExtended.do", { orderId: ref, language: "fr" })
  if (ctpError(j)) return { paid: false, amountMinor: 0, failed: false }
  const s = Number(j.orderStatus ?? j.OrderStatus ?? -1)
  const amount = Number(j.amount ?? j.Amount ?? 0) || 0
  // 1 : montant bloqué (paiement en deux étapes) ; 2 : montant débité. 3 : annulé ; 4 : remboursé ; 6 : refusé.
  return { paid: s === 1 || s === 2, amountMinor: amount, failed: s === 3 || s === 4 || s === 6 }
}
