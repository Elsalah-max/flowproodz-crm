import {
  Activity,
  FileText,
  FileSignature,
  Repeat,
  Landmark,
  Plug,
  ReceiptText,
  Building2,
  CalendarDays,
  ChartColumn,
  Megaphone,
  Handshake,
  LayoutDashboard,
  Mail,
  Settings,
  ShieldCheck,
  Target,
  TrendingUp,
  UserCheck,
  Users,
  UsersRound,
  Wallet,
  Zap,
  Bot,
} from "lucide-react"

export const navigation = [
  {
    label: "nav.overview",
    items: [
      { title: "nav.dashboard", url: "/dashboard", icon: LayoutDashboard },
      { title: "nav.reports", url: "/reports", icon: ChartColumn },
      { title: "nav.ads", url: "/ads", icon: Megaphone, ownerOnly: true },
      { title: "nav.siteStats", url: "/site-stats", icon: ChartColumn, ownerOnly: true },
    ],
  },
  {
    label: "nav.crm",
    items: [
      { title: "nav.leads", url: "/leads", icon: Target },
      { title: "nav.clients", url: "/clients", icon: UserCheck },
      { title: "nav.contacts", url: "/contacts", icon: Users },
      { title: "nav.companies", url: "/companies", icon: Building2 },
      { title: "nav.deals", url: "/deals", icon: Handshake },
      { title: "nav.inbox", url: "/inbox", icon: Mail },
    ],
  },
  {
    label: "nav.followUp",
    items: [
      { title: "nav.activities", url: "/activities", icon: Activity },
      { title: "nav.calendar", url: "/calendar", icon: CalendarDays },
      { title: "nav.automations", url: "/automations", icon: Zap },
      { title: "nav.agent", url: "/agent", icon: Bot },
    ],
  },
  {
    label: "nav.billing",
    items: [
      { title: "nav.quotes", url: "/billing/quotes", icon: FileSignature },
      { title: "nav.invoices", url: "/billing", icon: FileText },
      { title: "nav.recurring", url: "/billing/recurring", icon: Repeat },
      { title: "nav.revenue", url: "/billing/revenue", icon: Landmark },
      { title: "nav.expenses", url: "/billing/expenses", icon: Wallet, ownerOnly: true },
      { title: "nav.results", url: "/billing/results", icon: TrendingUp, ownerOnly: true },
      { title: "nav.billingSettings", url: "/billing/settings", icon: ReceiptText },
    ],
  },
  {
    label: "nav.workspace",
    items: [
      { title: "nav.team", url: "/team", icon: UsersRound },
      { title: "nav.integrations", url: "/integrations", icon: Plug },
      { title: "nav.settings", url: "/settings", icon: Settings },
    ],
  },
] as const

/** Visible uniquement par l'administrateur de la plateforme. */
export const ADMIN_NAV = [
  { label: "nav.platform", items: [{ title: "nav.admin", url: "/admin", icon: ShieldCheck }] },
] as const
