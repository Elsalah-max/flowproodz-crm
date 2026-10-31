import { Link } from "@tanstack/react-router"

export function Footer() {
  return (
    <footer className="bg-[#0E141A] text-[#D5DBE0]">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr] lg:px-8">
        <div>
          <img src="/brand/logo-white.png" alt="Flowproodz" className="h-8 w-auto" />
          <p className="mt-4 max-w-xs text-sm leading-6 text-[#D5DBE0]/80">
            Le CRM qui rassemble vos clients, vos opportunités et vos échanges au même endroit.
          </p>
        </div>
        <nav aria-label="Produit" className="grid content-start gap-2 text-sm">
          <p className="mb-1 font-semibold text-white">Produit</p>
          <a href="#fonctionnalites" className="hover:text-white">Fonctionnalités</a>
          <a href="#comment-ca-marche" className="hover:text-white">Comment ça marche</a>
          <a href="#faqs" className="hover:text-white">Questions fréquentes</a>
        </nav>
        <nav aria-label="Compte" className="grid content-start gap-2 text-sm">
          <p className="mb-1 font-semibold text-white">Compte</p>
          <Link to="/login" className="hover:text-white">Se connecter</Link>
          <Link to="/signup" className="hover:text-white">Créer mon espace</Link>
          <a href="mailto:contact@proodz.com" className="hover:text-white">contact@proodz.com</a>
        </nav>
      </div>
      <div className="border-t border-white/10 py-5 text-center text-xs text-[#D5DBE0]/70">
        © 2026 Flowproodz. Tous droits réservés.
      </div>
    </footer>
  )
}
