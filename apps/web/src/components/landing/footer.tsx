import { Link } from "@tanstack/react-router"
import { useT } from "@/i18n"
import { LANDING_LINKS } from "./navbar"

export function Footer() {
  const t = useT()
  return (
    <footer className="bg-[#0E141A] text-[#D5DBE0]">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr] lg:px-8">
        <div>
          <img src="/brand/logo-white.png" alt="Flowproodz" className="h-8 w-auto" />
          <p className="mt-4 max-w-xs text-sm leading-6 text-[#D5DBE0]/80">{t("lp.footer.tagline")}</p>
        </div>
        <nav aria-label={t("lp.footer.product")} className="grid content-start gap-2 text-sm">
          <p className="mb-1 font-semibold text-white">{t("lp.footer.product")}</p>
          {LANDING_LINKS.map((l) => (
            <a key={l.href} href={l.href} className="hover:text-white">
              {t(l.label)}
            </a>
          ))}
        </nav>
        <nav aria-label={t("lp.footer.account")} className="grid content-start gap-2 text-sm">
          <p className="mb-1 font-semibold text-white">{t("lp.footer.account")}</p>
          <Link to="/login" className="hover:text-white">{t("lp.nav.login")}</Link>
          <Link to="/signup" className="hover:text-white">{t("lp.nav.signup")}</Link>
          <a href="/a-propos#contact" className="hover:text-white">{t("legal.contact")}</a>
          <a href="mailto:flowproodz@gmail.com" className="hover:text-white">flowproodz@gmail.com</a>
        </nav>
        <nav aria-label={t("legal.nav")} className="grid content-start gap-2 text-sm">
          <p className="mb-1 font-semibold text-white">{t("legal.nav")}</p>
          <Link to="/a-propos" className="hover:text-white">{t("legal.about")}</Link>
          <Link to="/cgu" className="hover:text-white">{t("legal.terms")}</Link>
          <Link to="/confidentialite" className="hover:text-white">{t("legal.privacy")}</Link>
          <Link to="/suppression-donnees" className="hover:text-white">{t("legal.deletion")}</Link>
        </nav>
      </div>
      <div className="border-t border-white/10 py-5 text-center text-xs text-[#D5DBE0]/70">
        <p>{t("lp.footer.operator")}</p>
        <p>{t("lp.footer.rights", { year: new Date().getFullYear() })}</p>
      </div>
    </footer>
  )
}
