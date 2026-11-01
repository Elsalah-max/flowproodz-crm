import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { MenuIcon, XIcon } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"

export const LANDING_LINKS: { label: TKey; href: string }[] = [
  { label: "lp.nav.features", href: "#fonctionnalites" },
  { label: "lp.nav.forWho", href: "#pour-qui" },
  { label: "lp.nav.how", href: "#comment-ca-marche" },
  { label: "lp.nav.faq", href: "#faqs" },
]

export function Navbar() {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <header className="sticky top-0 z-50 border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" aria-label={t("lp.nav.home")}>
          <img src="/brand/logo-dark.png" alt="Flowproodz" className="h-8 w-auto dark:hidden" />
          <img src="/brand/logo-white.png" alt="" aria-hidden className="hidden h-8 w-auto dark:block" />
        </Link>

        <nav aria-label={t("lp.nav.main")} className="hidden items-center gap-8 md:flex">
          {LANDING_LINKS.map((l) => (
            <a key={l.href} href={l.href} className="text-sm font-medium text-muted-foreground hover:text-foreground">
              {t(l.label)}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <LanguageSwitcher />
          <Link to="/login" className={buttonVariants({ variant: "ghost" })}>
            {t("lp.nav.login")}
          </Link>
          <Link to="/signup" className={buttonVariants()}>
            {t("lp.nav.signup")}
          </Link>
        </div>

        <button
          type="button"
          className="inline-flex size-10 items-center justify-center rounded-lg border md:hidden"
          aria-label={open ? t("lp.nav.close") : t("lp.nav.open")}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <XIcon className="size-5" /> : <MenuIcon className="size-5" />}
        </button>
      </div>

      {open && (
        <div className="border-t bg-background px-4 pb-4 md:hidden">
          <nav aria-label={t("lp.nav.mobile")} className="grid gap-1 py-3">
            {LANDING_LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                {t(l.label)}
              </a>
            ))}
          </nav>
          <div className="grid gap-2">
            <LanguageSwitcher />
            <Link to="/login" className={buttonVariants({ variant: "outline" })}>
              {t("lp.nav.login")}
            </Link>
            <Link to="/signup" className={buttonVariants()}>
              {t("lp.nav.signup")}
            </Link>
          </div>
        </div>
      )}
    </header>
  )
}
