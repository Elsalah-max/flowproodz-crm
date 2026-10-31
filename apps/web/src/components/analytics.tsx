import { useEffect, useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { useT } from "@/i18n"
import { getPublicConfig } from "@/server/public-config"

const KEY = "analytics-consent"
type Consent = "granted" | "denied" | null

const read = (): Consent => {
  try {
    const v = localStorage.getItem(KEY)
    return v === "granted" || v === "denied" ? v : null
  } catch {
    return null
  }
}

function loadGtag(id: string) {
  if (document.getElementById("ga-gtag")) return
  const w = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void }
  w.dataLayer = w.dataLayer || []
  w.gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer.push(arguments)
  }
  w.gtag("js", new Date())
  w.gtag("config", id, { anonymize_ip: true })
  const s = document.createElement("script")
  s.id = "ga-gtag"
  s.async = true
  s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`
  document.head.appendChild(s)
}

/** Google Analytics (GA4) pour le site public uniquement, après accord du visiteur. N'affiche rien si GA_MEASUREMENT_ID n'est pas défini. */
export function Analytics() {
  const t = useT()
  const [gaId, setGaId] = useState<string | null>(null)
  const [consent, setConsent] = useState<Consent>(null)

  useEffect(() => {
    setConsent(read())
    getPublicConfig().then((c) => setGaId(c.gaId)).catch(() => setGaId(null))
  }, [])

  useEffect(() => {
    if (gaId && consent === "granted") loadGtag(gaId)
  }, [gaId, consent])

  const choose = (v: "granted" | "denied") => {
    try {
      localStorage.setItem(KEY, v)
    } catch {
      /* stockage indisponible : le choix vaut pour cette visite */
    }
    setConsent(v)
  }

  if (!gaId || consent !== null) return null
  return (
    <div role="dialog" aria-label={t("analytics.title")} className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-lg">
      <p className="min-w-60 flex-1 text-sm text-muted-foreground">{t("analytics.text")}</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => choose("denied")}>
          {t("analytics.refuse")}
        </Button>
        <Button size="sm" onClick={() => choose("granted")}>
          {t("analytics.accept")}
        </Button>
      </div>
    </div>
  )
}
