
export type ContactStatus = "Active" | "Lead" | "Lost" | "prospect" | "actif" | "inactif"

export type Contact = {
  id: string
  name: string
  company: string
  email: string
  phone: string
  country: string
  status: ContactStatus
  sector?: string
  tags?: string
  owner?: string
  lastContacted: string
   location?: string
  timezone?: string
  avatarUrl?: string
}

export const contactStatusStyles: Record<string, string> = {
  Active:
    "border-emerald-200 bg-emerald-50 text-emerald-700",
  Lead:
    "border-blue-200 bg-blue-50 text-blue-700",
  Lost:
    "border-red-200 bg-red-50 text-red-700",
  prospect:
    "border-amber-200 bg-amber-50 text-amber-700",
  actif:
    "border-emerald-200 bg-emerald-50 text-emerald-700",
  inactif:
    "border-slate-200 bg-slate-50 text-slate-700",
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("")
}