import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import type { ReactNode } from "react"
import { setFormatLocale } from "@/lib/format"
import { en } from "./en"
import { fr } from "./fr"
import type { TKey } from "./fr"

export type Lang = "fr" | "en"
export type { TKey }

const dictionaries: Record<Lang, Record<TKey, string>> = { fr, en }
const STORAGE_KEY = "lang"

type Vars = Record<string, string | number>

function interpolate(text: string, vars?: Vars) {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] !== undefined ? String(vars[name]) : `{${name}}`))
}

type Ctx = {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: TKey, vars?: Vars) => string
}

const I18nContext = createContext<Ctx>({
  lang: "fr",
  setLang: () => {},
  t: (key, vars) => interpolate(fr[key], vars),
})

const localeOf = (lang: Lang) => (lang === "en" ? "en-GB" : "fr-FR")

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("fr")

  // Langue mémorisée (sinon langue du navigateur, sinon français).
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved === "fr" || saved === "en") {
        setLangState(saved)
        return
      }
      if (navigator.language.toLowerCase().startsWith("en")) setLangState("en")
    } catch {
      /* stockage indisponible : on garde le français */
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
    setFormatLocale(localeOf(lang))
  }, [lang])

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    setFormatLocale(localeOf(next))
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignoré */
    }
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      lang,
      setLang,
      t: (key, vars) => interpolate(dictionaries[lang][key] ?? fr[key] ?? key, vars),
    }),
    [lang, setLang],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}

export function useT() {
  return useContext(I18nContext).t
}
