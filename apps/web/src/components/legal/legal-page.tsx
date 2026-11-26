import { Link } from "@tanstack/react-router"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { useI18n } from "@/i18n"
import { formatDate } from "@/lib/format"
import { LEGAL_UPDATED } from "@/lib/legal-content"
import type { LegalDoc } from "@/lib/legal-content"

/** Mise en page commune des pages légales (publiques, lisibles sans compte). */
export function LegalPage({ doc }: { doc: LegalDoc }) {
  const { t } = useI18n()
  return (
    <div className="min-h-svh bg-muted/30">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/" aria-label="Flowproodz">
            <img src="/brand/logo-dark.png" alt="Flowproodz" className="h-8 w-auto" />
          </Link>
          <LanguageSwitcher />
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{doc.title}</h1>
          <p className="mt-1 text-xs text-muted-foreground">{t("legal.updated", { date: formatDate(LEGAL_UPDATED) })}</p>
          <p className="mt-4 text-sm leading-6">{doc.intro}</p>
        </div>
        {doc.blocks.map((b) => (
          <section key={b.h} id={b.id} className="grid scroll-mt-6 gap-2">
            <h2 className="font-semibold">{b.h}</h2>
            {b.p?.map((x) => (
              <p key={x} className="text-sm leading-6 text-muted-foreground">
                {x}
              </p>
            ))}
            {b.list && (
              <ul className="grid list-disc gap-1 pl-5 text-sm leading-6 text-muted-foreground">
                {b.list.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <nav aria-label={t("legal.nav")} className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-4 text-sm">
          <Link to="/a-propos" className="underline-offset-4 hover:underline">
            {t("legal.about")}
          </Link>
          <Link to="/cgu" className="underline-offset-4 hover:underline">
            {t("legal.terms")}
          </Link>
          <Link to="/confidentialite" className="underline-offset-4 hover:underline">
            {t("legal.privacy")}
          </Link>
          <Link to="/suppression-donnees" className="underline-offset-4 hover:underline">
            {t("legal.deletion")}
          </Link>
        </nav>
      </main>
    </div>
  )
}
