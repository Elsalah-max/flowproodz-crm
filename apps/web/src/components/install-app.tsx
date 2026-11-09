import { useEffect, useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { CheckIcon, DownloadIcon, ShareIcon, SmartphoneIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { useT } from "@/i18n"

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }
type InstallWindow = Window & { __fpInstall?: PromptEvent }

/** État de l'installation : déjà installée, installable (Chrome/Edge/Android), iPhone (Partager → Sur l'écran d'accueil), ou rien. */
export function useInstallApp() {
  // Démo : pas d'installation (l'espace est effacé au bout de 24 h, ce n'est pas un vrai compte).
  const demo = useRouteContext({ from: "/_app", select: (c) => c.session.demo })
  const [state, setState] = useState<"installed" | "ready" | "ios" | "none">("none")
  useEffect(() => {
    if (demo) {
      // Retire aussi le manifeste : le navigateur ne propose plus « Installer » dans sa barre d'adresse.
      document.querySelector('link[rel="manifest"]')?.remove()
      return
    }
    const w = window as InstallWindow
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    const compute = () => setState(standalone ? "installed" : w.__fpInstall ? "ready" : ios ? "ios" : "none")
    compute()
    const installed = () => setState("installed")
    window.addEventListener("fp-installable", compute)
    window.addEventListener("appinstalled", installed)
    return () => {
      window.removeEventListener("fp-installable", compute)
      window.removeEventListener("appinstalled", installed)
    }
  }, [demo])
  const install = async () => {
    const w = window as InstallWindow
    const e = w.__fpInstall
    if (!e) return
    await e.prompt()
    const { outcome } = await e.userChoice
    w.__fpInstall = undefined
    setState(outcome === "accepted" ? "installed" : "none")
  }
  return { state, install, demo }
}

/** Bloc « Appli sur votre téléphone » des Paramètres. */
export function InstallAppCard() {
  const t = useT()
  const { state, install, demo } = useInstallApp()
  if (demo) return null
  return (
    <div className="border-t pt-5" data-testid="install-card" data-state={state}>
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <SmartphoneIcon className="size-4" /> {t("pwa.title")}
      </h3>
      <p className="mb-3 text-xs text-muted-foreground">{t("pwa.hint")}</p>
      {state === "installed" && (
        <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
          <CheckIcon className="size-4" /> {t("pwa.installed")}
        </p>
      )}
      {state === "ready" && (
        <Button onClick={() => void install()}>
          <DownloadIcon /> {t("pwa.install")}
        </Button>
      )}
      {state === "ios" && (
        <p className="text-sm">
          {t("pwa.ios1")} <ShareIcon className="inline size-4 align-text-bottom" aria-label={t("pwa.share")} /> {t("pwa.ios2")}
        </p>
      )}
      {state === "none" && (
        <ul className="grid gap-1 text-sm text-muted-foreground">
          <li>{t("pwa.android")}</li>
          <li>{t("pwa.iphone")}</li>
          <li>{t("pwa.desktop")}</li>
        </ul>
      )}
    </div>
  )
}

