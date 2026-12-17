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

/** Clés qui existent au singulier (.one) et au pluriel (.other). */
type PluralBase = { [K in TKey]: K extends `${infer B}.one` ? (`${B}.other` extends TKey ? B : never) : never }[TKey]

type Ctx = {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: TKey, vars?: Vars) => string
  /** Singulier ou pluriel selon la langue ; {count} est fourni automatiquement. */
  tp: (base: PluralBase, count: number, vars?: Vars) => string
  /** Libellé d'une valeur enregistrée (étape, type…) : la valeur elle-même si aucune traduction. */
  tv: (prefix: string, value: string) => string
}

const isOne = (lang: Lang, count: number) => (lang === "fr" ? Math.abs(count) < 2 : count === 1)

const I18nContext = createContext<Ctx>({
  lang: "fr",
  setLang: () => {},
  t: (key, vars) => interpolate(fr[key], vars),
  tp: (base, count, vars) => interpolate(fr[`${base}.${isOne("fr", count) ? "one" : "other"}` as TKey], { count, ...vars }),
  tv: (prefix, value) => (fr as Record<string, string>)[`${prefix}.${value}`] ?? value,
})

const localeOf = (lang: Lang) => (lang === "en" ? "en-GB" : "fr-FR")

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("fr")

  // Langue mémorisée (sinon langue du navigateur, sinon français).
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      const next: Lang | null =
        saved === "fr" || saved === "en" ? saved : navigator.language.toLowerCase().startsWith("en") ? "en" : null
      // Dates et montants doivent suivre la langue dès le premier rendu dans cette langue.
      if (next) {
        setFormatLocale(localeOf(next))
        setLangState(next)
      }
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
    () => {
      const t = (key: TKey, vars?: Vars) => interpolate(dictionaries[lang][key] ?? fr[key] ?? key, vars)
      return {
        lang,
        setLang,
        t,
        tp: (base: PluralBase, count: number, vars?: Vars) =>
          t(`${base}.${isOne(lang, count) ? "one" : "other"}` as TKey, { count, ...vars }),
        tv: (prefix: string, optionValue: string) =>
          (dictionaries[lang] as Record<string, string>)[`${prefix}.${optionValue}`] ?? optionValue,
      }
    },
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
