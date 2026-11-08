import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router"

import appCss from "@workspace/ui/globals.css?url"

import { ThemeProvider } from "@workspace/ui/components/theme-provider"
import { Toaster } from "@/components/toast"
import { I18nProvider, useT } from "@/i18n"

// Appli installable : enregistre le service worker (pages hors connexion, fichiers statiques en cache).
const swScript = `
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); });
}
window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); window.__fpInstall = e; window.dispatchEvent(new Event("fp-installable")); });
`

const themeInitScript = `
(function() {
  try {
    var theme = localStorage.getItem("theme") || "system";
    var isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", isDark);
  } catch (e) {}
})();
`

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "theme-color", content: "#17212B" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Flowproodz" },
        {
          title: "Flowproodz",
        },
        {
          name: "description",
          content:
            "CRM conversationnel pour suivre vos clients, vos opportunités et vos échanges d'équipe.",
        },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "32x32",
        href: `${import.meta.env.BASE_URL}favicon-32x32.png`,
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "16x16",
        href: `${import.meta.env.BASE_URL}favicon-16x16.png`,
      },
      {
        rel: "icon",
        type: "image/x-icon",
        href: `${import.meta.env.BASE_URL}favicon.ico`,
      },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
    ],
  }),

  notFoundComponent: NotFound,

  shellComponent: RootDocument,
})

function NotFound() {
  const t = useT()
  return (
    <main className="container mx-auto p-4 pt-16">
      <h1 className="text-xl font-semibold">{t("notFound.title")}</h1>
      <p className="text-muted-foreground">{t("notFound.text")}</p>
      <a href="/dashboard" className="text-primary underline">{t("notFound.back")}</a>
    </main>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script dangerouslySetInnerHTML={{ __html: swScript }} />
      </head>

      <body>
        <I18nProvider>
          <ThemeProvider>{children}<Toaster /></ThemeProvider>
        </I18nProvider>
        <Scripts />
      </body>
    </html>
  )
}