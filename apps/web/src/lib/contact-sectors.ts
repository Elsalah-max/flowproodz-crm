export const CONTACT_SECTORS = [
  "Tourisme / Voyages",
  "Mobilier / Ameublement",
  "Location de voitures",
  "Immobilier",
  "Automobile / Concessionnaire",
  "Hors cible",
  "Beauté / Bien-être",
  "Restauration",
  "Garage",
  "Bâtiment / Énergie",
  "Services B2B",
  "Hôtellerie",
] as const

export type ContactSector = (typeof CONTACT_SECTORS)[number]

export function isContactSector(v: string | null | undefined): v is ContactSector {
  return v === null || v === undefined || v === "" || (CONTACT_SECTORS as readonly string[]).includes(v)
}
