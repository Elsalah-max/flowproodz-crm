import dns from "node:dns/promises"
import net from "node:net"

// Récupération d'une URL fournie par un client (scan de site web) : l'adresse n'est jamais de confiance,
// donc on bloque tout ce qui pointerait vers le réseau interne (SSRF) avant de s'y connecter.

export class UnsafeUrl extends Error {}

const MAX_BYTES = 2_000_000
const MAX_REDIRECTS = 3
const TIMEOUT_MS = 10_000

function isPrivateIp(ip: string) {
  const type = net.isIP(ip)
  if (type === 4) {
    const [a, b] = ip.split(".").map(Number)
    if (a === 10) return true
    if (a === 127) return true
    if (a === 169 && b === 254) return true // lien-local, inclut les métadonnées cloud (169.254.169.254)
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 0) return true
    return false
  }
  if (type === 6) {
    const low = ip.toLowerCase()
    if (low === "::1") return true
    if (low.startsWith("fe80:") || low.startsWith("fc") || low.startsWith("fd")) return true
    if (low.startsWith("::ffff:")) return isPrivateIp(low.slice(7)) // IPv4 mappée
    return false
  }
  return true // ni IPv4 ni IPv6 reconnu : on refuse par prudence
}

async function assertPublicHost(hostname: string) {
  const literal = net.isIP(hostname)
  if (literal) {
    if (isPrivateIp(hostname)) throw new UnsafeUrl("Adresse réseau non autorisée.")
    return
  }
  if (hostname === "localhost") throw new UnsafeUrl("Adresse réseau non autorisée.")
  let addrs: string[]
  try {
    addrs = (await dns.lookup(hostname, { all: true })).map((a) => a.address)
  } catch {
    throw new UnsafeUrl("Site introuvable (nom de domaine invalide).")
  }
  if (!addrs.length || addrs.some(isPrivateIp)) throw new UnsafeUrl("Adresse réseau non autorisée.")
}

/** Récupère une page web fournie par un utilisateur, en bloquant toute adresse réseau interne, même après redirection. */
export async function fetchPublicPage(startUrl: string): Promise<{ text: string; finalUrl: string }> {
  let url: URL
  try {
    url = new URL(startUrl)
  } catch {
    throw new UnsafeUrl("Adresse invalide.")
  }
  for (let hop = 0; ; hop++) {
    if (!["http:", "https:"].includes(url.protocol)) throw new UnsafeUrl("Seules les adresses http(s) sont acceptées.")
    await assertPublicHost(url.hostname)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    let res: Response
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; FlowproodzAgent/1.0; +https://flowproodz.com)" },
      })
    } catch (e) {
      if ((e as Error).name === "AbortError") throw new UnsafeUrl("Le site n'a pas répondu à temps.")
      throw new UnsafeUrl("Impossible de joindre ce site.")
    } finally {
      clearTimeout(timer)
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location")
      if (!loc) throw new UnsafeUrl("Redirection invalide.")
      if (hop >= MAX_REDIRECTS) throw new UnsafeUrl("Trop de redirections.")
      url = new URL(loc, url)
      continue
    }
    if (!res.ok) throw new UnsafeUrl(`Le site a répondu avec une erreur (${res.status}).`)
    const type = res.headers.get("content-type") ?? ""
    if (!/text\/html|text\/plain/i.test(type)) throw new UnsafeUrl("Ce n'est pas une page web lisible.")
    const reader = res.body?.getReader()
    if (!reader) throw new UnsafeUrl("Réponse vide.")
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new UnsafeUrl("Page trop volumineuse.")
      }
      chunks.push(value)
    }
    const html = Buffer.concat(chunks).toString("utf-8")
    return { text: htmlToText(html), finalUrl: url.toString() }
  }
}

/** Extraction de texte très simple : retire scripts/styles/balises, décode les entités courantes. */
export function htmlToText(html: string) {
  let t = html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
  t = t
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
  return t
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
}
