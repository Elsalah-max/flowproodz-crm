import {
  Building2,
  Handshake,
  LayoutDashboard,
  ListChecks,
  Mail,
  Settings,
  ShieldCheck,
  Users,
  UsersRound
  
} from "lucide-react"
import type {LucideIcon} from "lucide-react";

export type NavItem = { title: string; url: string; icon: LucideIcon }
export type NavGroup = { label: string; items: NavItem[] }

export const navigation: NavGroup[] = [
  {
    label: "Pilotage",
    items: [{ title: "Tableau de bord", url: "/dashboard", icon: LayoutDashboard }],
  },
  {
    label: "CRM",
    items: [
      { title: "Contacts", url: "/contacts", icon: Users },
      { title: "Entreprises", url: "/companies", icon: Building2 },
      { title: "Opportunités", url: "/deals", icon: Handshake },
      { title: "Activités", url: "/activities", icon: ListChecks },
      { title: "Inbox", url: "/inbox", icon: Mail },
    ],
  },
  {
    label: "Espace",
    items: [
      { title: "Équipe", url: "/team", icon: UsersRound },
      { title: "Paramètres", url: "/settings", icon: Settings },
    ],
  },
]

/** Visible uniquement par l'administrateur de la plateforme. */
export const ADMIN_NAV: NavGroup[] = [
  { label: "Plateforme", items: [{ title: "Administration", url: "/admin", icon: ShieldCheck }] },
]
