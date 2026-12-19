// Flowproodz : appli installable. Pages toujours chargées depuis le réseau (données à jour),
// page « hors connexion » si le réseau manque ; fichiers statiques versionnés (/assets/) mis en cache.
const VERSION = "fp-v2"
const STATIC = `${VERSION}-static`
const PRECACHE = ["/offline.html", "/brand/symbol-orange.png", "/icons/icon-192.png"]

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => /^fp-v\d+-static$/.test(k) && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// Une navigation refusée avant React peut donner une page vide. Pas de relance
// automatique, pas de données privées enregistrées, statut HTTP conservé.
function busyPage(response) {
  const retry = response.headers.get("Retry-After")
  const delay = retry && /^\d+$/.test(retry) ? Number(retry) : Math.ceil((Date.parse(retry || "") - Date.now()) / 1000)
  const wait = Number.isFinite(delay) && delay > 0 ? `Attendez au moins ${delay} s` : "Patientez quelques instants"
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
  }
  if (retry) headers["Retry-After"] = retry
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Accès temporairement limité · Flowproodz</title>
<style>body{margin:0;background:#f5f7f8;color:#17212b;font:1rem/1.55 system-ui}main{max-width:30rem;margin:12vh auto;padding:1.6rem}h1{font-size:1.7rem;line-height:1.25}a{display:inline-block;color:white;background:#17212b;padding:.7rem 1rem;border-radius:.6rem;text-decoration:none}</style>
<main><strong>Flowproodz</strong> · 429<h1>Accès temporairement limité</h1>
<p>${wait} avant de rouvrir la page. Si vous veniez d’envoyer un message, vérifiez la discussion avant de le renvoyer.</p>
<a href="">Rouvrir la page</a></main></html>`, { status: 429, headers })
}

self.addEventListener("fetch", (event) => {
  const req = event.request
  if (req.method !== "GET") return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  // Jamais de cache pour l'API, l'authentification, les fonctions serveur et les exports.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_serverFn") || url.pathname.startsWith("/_server")) return

  if (req.mode === "navigate") {
    event.respondWith(fetch(req).then((res) => res.status === 429 && !res.redirected && !res.headers.has("cf-mitigated") && !res.headers.get("content-type")?.includes("text/html") ? busyPage(res) : res)
      .catch(() => caches.match("/offline.html")))
    return
  }
  // Fichiers à nom versionné : immuables, servis depuis le cache après le premier chargement.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req)
        if (hit) return hit
        const res = await fetch(req)
        if (res.status === 200 && !res.redirected && !/no-store|private/i.test(res.headers.get("cache-control") || "") && !res.headers.get("content-type")?.includes("text/html")) {
          void cache.put(req, res.clone()).catch(() => {})
        }
        return res
      }),
    )
  }
})
