// Adaptateur : les écrans du template attendent ces formes de données ;
// elles sont fournies par les fonctions serveur (PostgreSQL) de l'application.
import { archiveContact, listContacts, saveContact } from "@/server/contacts"
import type { ContactRow } from "@/server/contacts"
import { listCompanies } from "@/server/companies"
import { formatDate } from "@/lib/format"

type Status = "prospect" | "actif" | "inactif"

const full = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim()

function toLegacy(c: ContactRow) {
  return {
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    name: full(c),
    company: c.companyName ?? "",
    companyId: c.companyId,
    email: c.email ?? "",
    phone: c.phone ?? "",
    country: c.country ?? "",
    status: c.status as Status,
    sector: c.sector ?? "",
    tags: c.tags ?? "",
    owner: c.ownerName ?? "",
    lastContacted: formatDate(c.createdAt),
  }
}

export async function getContacts(_input?: unknown) {
  return (await listContacts({})).map(toLegacy)
}

export async function getCompanies(_input?: unknown) {
  return listCompanies({})
}

type ContactInput = {
  id?: string
  firstName?: string
  lastName?: string
  name?: string
  email?: string
  phone?: string
  country?: string
  status?: string
  sector?: string | null
  companyId?: string | null
}

function split(c: ContactInput) {
  if (c.firstName !== undefined) return { firstName: c.firstName, lastName: c.lastName ?? "" }
  const parts = (c.name ?? "").trim().split(/\s+/)
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") }
}

export async function createContact({ data }: { data: ContactInput }) {
  return saveContact({
    data: { ...split(data), email: data.email ?? "", phone: data.phone ?? "", country: data.country ?? "", status: (data.status as Status) || "prospect", sector: data.sector ?? null, companyId: data.companyId ?? null },
  })
}

export async function updateContact({ data }: { data: ContactInput }) {
  return saveContact({
    data: { id: data.id, ...split(data), email: data.email ?? "", phone: data.phone ?? "", country: data.country, status: (data.status as Status) || "prospect", sector: data.sector ?? null, companyId: data.companyId ?? null },
  })
}

export async function deleteContact({ data }: { data: { id: string } }) {
  return archiveContact({ data: { id: data.id } })
}
