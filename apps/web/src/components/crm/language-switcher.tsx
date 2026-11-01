import { GlobeIcon } from "lucide-react"
import { useI18n } from "@/i18n"
import type { Lang } from "@/i18n"

const OPTIONS: { value: Lang; short: string; label: string }[] = [
  { value: "fr", short: "FR", label: "Français" },
  { value: "en", short: "EN", label: "English" },
]

/** Bouton de langue FR / EN : le choix est mémorisé sur cet appareil. */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const { lang, setLang } = useI18n()
  return (
    <div
      role="group"
      aria-label={lang === "fr" ? "Langue" : "Language"}
      className={`inline-flex items-center gap-0.5 rounded-full border bg-card p-0.5 text-xs font-medium ${className}`}
    >
      <GlobeIcon className="ml-1.5 hidden size-3.5 text-muted-foreground sm:block" aria-hidden />
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.value}
          title={o.label}
          aria-label={o.label}
          aria-pressed={lang === o.value}
          onClick={() => setLang(o.value)}
          className={`rounded-full px-2 py-1 transition-colors sm:px-2.5 ${
            lang === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {o.short}
        </button>
      ))}
    </div>
  )
}
