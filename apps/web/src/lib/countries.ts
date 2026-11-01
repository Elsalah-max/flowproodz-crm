// Pays des contacts : code ISO à deux lettres, deviné depuis l'indicatif du téléphone si besoin.

const DIAL: Record<string, string> = {
  // Afrique
  "20": "EG", "211": "SS", "212": "MA", "213": "DZ", "216": "TN", "218": "LY", "220": "GM", "221": "SN", "222": "MR",
  "223": "ML", "224": "GN", "225": "CI", "226": "BF", "227": "NE", "228": "TG", "229": "BJ", "230": "MU", "231": "LR",
  "232": "SL", "233": "GH", "234": "NG", "235": "TD", "236": "CF", "237": "CM", "238": "CV", "239": "ST", "240": "GQ",
  "241": "GA", "242": "CG", "243": "CD", "244": "AO", "245": "GW", "248": "SC", "249": "SD", "250": "RW", "251": "ET",
  "252": "SO", "253": "DJ", "254": "KE", "255": "TZ", "256": "UG", "257": "BI", "258": "MZ", "260": "ZM", "261": "MG",
  "262": "RE", "263": "ZW", "264": "NA", "265": "MW", "266": "LS", "267": "BW", "268": "SZ", "269": "KM", "27": "ZA",
  "291": "ER",
  // Europe
  "30": "GR", "31": "NL", "32": "BE", "33": "FR", "34": "ES", "350": "GI", "351": "PT", "352": "LU", "353": "IE",
  "354": "IS", "355": "AL", "356": "MT", "357": "CY", "358": "FI", "359": "BG", "36": "HU", "370": "LT", "371": "LV",
  "372": "EE", "373": "MD", "374": "AM", "375": "BY", "376": "AD", "377": "MC", "378": "SM", "380": "UA", "381": "RS",
  "382": "ME", "383": "XK", "385": "HR", "386": "SI", "387": "BA", "389": "MK", "39": "IT", "40": "RO", "41": "CH",
  "420": "CZ", "421": "SK", "423": "LI", "43": "AT", "44": "GB", "45": "DK", "46": "SE", "47": "NO", "48": "PL", "49": "DE",
  // Amériques (+1 et +7 sont partagés entre plusieurs pays : pas de devinette)
  "501": "BZ", "502": "GT", "503": "SV", "504": "HN", "505": "NI", "506": "CR", "507": "PA", "509": "HT", "51": "PE",
  "52": "MX", "53": "CU", "54": "AR", "55": "BR", "56": "CL", "57": "CO", "58": "VE", "590": "GP", "591": "BO",
  "592": "GY", "593": "EC", "594": "GF", "595": "PY", "596": "MQ", "597": "SR", "598": "UY",
  // Asie, Moyen-Orient, Océanie
  "60": "MY", "61": "AU", "62": "ID", "63": "PH", "64": "NZ", "65": "SG", "66": "TH", "673": "BN", "675": "PG",
  "679": "FJ", "687": "NC", "689": "PF", "81": "JP", "82": "KR", "84": "VN", "852": "HK", "853": "MO", "855": "KH",
  "856": "LA", "86": "CN", "880": "BD", "886": "TW", "90": "TR", "91": "IN", "92": "PK", "93": "AF", "94": "LK",
  "95": "MM", "960": "MV", "961": "LB", "962": "JO", "963": "SY", "964": "IQ", "965": "KW", "966": "SA", "967": "YE",
  "968": "OM", "970": "PS", "971": "AE", "972": "IL", "973": "BH", "974": "QA", "975": "BT", "976": "MN", "977": "NP",
  "98": "IR", "992": "TJ", "993": "TM", "994": "AZ", "995": "GE", "996": "KG", "998": "UZ",
}

/** Pays proposés en tête de liste (marchés principaux). */
const FIRST = ["TN", "FR", "MA", "DZ", "LY"]

export const COUNTRY_CODES: readonly string[] = [...new Set([...Object.values(DIAL), "US", "CA", "RU", "KZ"])]

export const isCountryCode = (v: string) => COUNTRY_CODES.includes(v)

/** « +216 71 123 456 » ou « 00216… » → « TN ». Numéro sans indicatif ou indicatif partagé → null. */
export function countryFromPhone(phone: string | null | undefined): string | null {
  if (!phone) return null
  let p = phone.replace(/[\s.\-()/]/g, "")
  if (p.startsWith("00")) p = "+" + p.slice(2)
  if (!p.startsWith("+")) return null
  const digits = p.slice(1)
  for (let n = 3; n >= 1; n--) {
    const hit = DIAL[digits.slice(0, n)]
    if (hit) return hit
  }
  return null
}

/** Dans un formulaire : le pays suit l'indicatif du téléphone tant qu'il n'a pas été choisi à la main. */
export function followPhone(prevPhone: string, prevCountry: string, phone: string): string {
  const auto = !prevCountry || prevCountry === countryFromPhone(prevPhone)
  return auto ? (countryFromPhone(phone) ?? "") : prevCountry
}

const names = new Map<string, Intl.DisplayNames>()

export function countryName(code: string, lang: string): string {
  let dn = names.get(lang)
  if (!dn) {
    dn = new Intl.DisplayNames([lang], { type: "region" })
    names.set(lang, dn)
  }
  return dn.of(code) ?? code
}

export const countryFlag = (code: string) =>
  String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))

export const countryLabel = (code: string, lang: string) => `${countryFlag(code)} ${countryName(code, lang)}`

/** Options du sélecteur : marchés principaux d'abord, puis le reste par ordre alphabétique. */
export function countryOptions(lang: string) {
  const label = (c: string) => countryLabel(c, lang)
  const rest = COUNTRY_CODES.filter((c) => !FIRST.includes(c)).sort((a, b) => countryName(a, lang).localeCompare(countryName(b, lang), lang))
  return [...FIRST, ...rest].map((value) => ({ value, label: label(value) }))
}
