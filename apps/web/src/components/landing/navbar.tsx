import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { MenuIcon, XIcon } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import { LanguageSwitcher } from "@/components/crm/language-switcher"

const LINKS = [
  { label: "Fonctionnalités", href: "#fonctionnalites" },
  { label: "Comment ça marche", href: "#comment-ca-marche" },
  { label: "Questions", href: "#faqs" },
]

export function Navbar() {
  const [open, setOpen] = useState(false)
  return (
    <header className="sticky top-0 z-50 border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" aria-label="Flowproodz, accueil">
          <img src="/brand/logo-dark.png" alt="Flowproodz" className="h-8 w-auto dark:hidden" />
          <img src="/brand/logo-white.png" alt="" aria-hidden className="hidden h-8 w-auto dark:block" />
        </Link>

        <nav aria-label="Navigation principale" className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="text-sm font-medium text-muted-foreground hover:text-foreground">
              {l.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <LanguageSwitcher />
          <Link to="/login" className={buttonVariants({ variant: "ghost" })}>
            Se connecter
          </Link>
          <Link to="/signup" className={buttonVariants()}>
            Créer mon espace
          </Link>
        </div>

        <button
          type="button"
          className="inline-flex size-10 items-center justify-center rounded-lg border md:hidden"
          aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <XIcon className="size-5" /> : <MenuIcon className="size-5" />}
        </button>
      </div>

      {open && (
        <div className="border-t bg-background px-4 pb-4 md:hidden">
          <nav aria-label="Navigation mobile" className="grid gap-1 py-3">
            {LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                {l.label}
              </a>
            ))}
          </nav>
          <div className="grid gap-2">
            <Link to="/login" className={buttonVariants({ variant: "outline" })}>
              Se connecter
            </Link>
            <Link to="/signup" className={buttonVariants()}>
              Créer mon espace
            </Link>
          </div>
        </div>
      )}
    </header>
  )
}
