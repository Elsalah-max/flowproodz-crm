// Limiteur de tentatives en mémoire (une instance de serveur) : connexion, double authentification, inscription.
// Les appels internes à Better Auth (auth.api.*) ne passent pas par son propre limiteur HTTP : ces fonctions serveur doivent donc limiter elles-mêmes.
import { createHash } from "node:crypto"

const buckets = new Map<string, number[]>()

/**
 * Enregistre une tentative pour `key` et renvoie true si la limite est dépassée (`max` tentatives par fenêtre de `windowMs`).
 * La mémoire est bornée : les clés expirées sont purgées de temps en temps.
 */
export function tooMany(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs)
  recent.push(now)
  buckets.set(key, recent)
  if (buckets.size > 50_000) for (const [k, v] of buckets) if (!v.some((t) => now - t < 60 * 60 * 1000)) buckets.delete(k)
  return recent.length > max
}

/** Remet le compteur à zéro (par exemple après une connexion réussie). */
export const resetLimit = (key: string) => void buckets.delete(key)

/**
 * Empreinte du client. Derrière le CDN de l'hébergeur, l'adresse réelle est x-real-ip, sinon la PREMIÈRE adresse de x-forwarded-for
 * (la dernière peut être celle du CDN, commune à tous les visiteurs). Une adresse peut être falsifiée : les limites par adresse sont donc
 * larges et ne servent qu'en complément des limites fortes (par e-mail pour la connexion, par cookie de connexion pour la double authentification).
 */
export function clientIp(headers: Headers): string {
  return (headers.get("x-real-ip") ?? (headers.get("x-forwarded-for") ?? "").split(",")[0] ?? "").trim() || "local"
}

/** Empreinte du cookie de connexion en cours (la double authentification exige un cookie signé obtenu par une vraie connexion). */
export const cookieKey = (headers: Headers) => createHash("sha256").update(headers.get("cookie") ?? "").digest("hex").slice(0, 32)
