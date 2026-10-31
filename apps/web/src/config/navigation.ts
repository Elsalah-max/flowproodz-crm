import {
  Activity,
  BarChart3,
  Building2,
  CalendarDays,
  Handshake,
  LayoutDashboard,
  Mail,
  Plus,
  Settings,
  ShieldCheck,
  Target,
  Users,
  UsersRound,
} from "lucide-react"

export const navigation = [
  {
    label: "nav.overview",
    items: [{ title: "nav.dashboard", url: "/dashboard", icon: LayoutDashboard }],
  },
  {
    label: "nav.analytics",
    items: [{ title: "nav.reports", url: "/reports", icon: BarChart3 }],
  },
  {
    label: "nav.crm",
    items: [
      {
        title: "nav.leads",
        url: "/leads",
        icon: Target,
        items: [
          { title: "nav.leadsAll", url: "/leads" },
          { title: "nav.pipeline", url: "/leads/pipeline" },
          { title: "nav.leadsNew", url: "/leads/new", icon: Plus },
        ],
      },
      { title: "nav.contacts", url: "/contacts", icon: Users },
      { title: "nav.companies", url: "/companies", icon: Building2 },
      {
        title: "nav.deals",
        url: "/deals",
        icon: Handshake,
        items: [
          { title: "nav.dealsAll", url: "/deals" },
          { title: "nav.pipeline", url: "/deals/pipeline" },
        ],
      },
      { title: "nav.inbox", url: "/inbox", icon: Mail },
    ],
  },
  {
    label: "nav.followUp",
    items: [
      { title: "nav.activities", url: "/activities", icon: Activity },
      { title: "nav.calendar", url: "/calendar", icon: CalendarDays },
    ],
  },
  {
    label: "nav.workspace",
    items: [{ title: "nav.team", url: "/team", icon: UsersRound }],
  },
  {
    label: "nav.settings",
    items: [{ title: "nav.settings", url: "/settings", icon: Settings }],
  },
] as const

/** Visible uniquement par l'administrateur de la plateforme. */
export const ADMIN_NAV = [
  { label: "nav.platform", items: [{ title: "nav.admin", url: "/admin", icon: ShieldCheck }] },
] as const
