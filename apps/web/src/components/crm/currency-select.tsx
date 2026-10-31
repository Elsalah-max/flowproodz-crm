import { SelectNative } from "@/components/crm/kit"
import { useI18n } from "@/i18n"
import { CURRENCIES } from "@/server/util"

/** Nom de la monnaie dans la langue de l'interface (ex. « TND · dinar tunisien »). */
export function currencyLabel(code: string, lang: string) {
  try {
    const name = new Intl.DisplayNames([lang], { type: "currency" }).of(code)
    return `${code} · ${name ?? code}`
  } catch {
    return code
  }
}

export function CurrencySelect({
  id,
  value,
  onChange,
  disabled,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  const { lang } = useI18n()
  return (
    <SelectNative
      id={id}
      value={value}
      disabled={disabled}
      onChange={onChange}
      options={CURRENCIES.map((c) => ({ value: c, label: currencyLabel(c, lang) }))}
    />
  )
}
