import type { ReactNode } from "react"
import { LanguageSwitcher } from "@/components/crm/language-switcher"

/** Cadre des pages publiques simples (mot de passe oublié, accès suspendu…). */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="relative flex min-h-svh items-center justify-center bg-muted/30 p-4">
      <LanguageSwitcher className="absolute top-4 right-4" />
      <div className="grid w-full max-w-sm gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <div>
          <img src="/brand/logo-dark.png" alt="Flowproodz" className="mb-4 h-9 w-auto" />
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {children}
      </div>
    </div>
  )
}
