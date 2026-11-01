import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router"

import appCss from "@workspace/ui/globals.css?url"

import { ThemeProvider } from "@workspace/ui/components/theme-provider"
import { Toaster } from "@/components/toast"
import { I18nProvider, useT } from "@/i18n"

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
        content: "width=device-width, initial-scale=1",
      },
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