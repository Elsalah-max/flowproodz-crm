import {
  Activity,
  Building2,
  Handshake,
  LayoutDashboard,
  Plus,
  Settings,
  Users,
  Mail,
  Phone,
} from "lucide-react"

export const navigation = [
  {
    label: "Accueil",
    items: [
      {
        title: "Dashboard",
        url: "/dashboard",
        icon: LayoutDashboard,
      },
    ],
  },

  {
    label: "CRM",
    items: [
      {
        title: "Inbox",
        url: "/inbox",
        icon: Mail,
        items: [
          { title: "Toutes", url: "/inbox" },
          { title: "Ouvertes", url: "/inbox?status=Ouvert" },
          { title: "Non assignées", url: "/inbox?status=Non assigné" },
          { title: "Résolues", url: "/inbox?status=Résolu" },
        ],
      },
      {
        title: "Contacts",
        url: "/contacts",
        icon: Users,
      },
      {
        title: "Entreprises",
        url: "/companies",
        icon: Building2,
      },
      {
        title: "Opportunités",
        url: "/deals",
        icon: Handshake,
        items: [
          { title: "Toutes", url: "/deals" },
          { title: "Pipeline", url: "/deals/pipeline" },
          { title: "Nouvelle opportunité", url: "/deals/new", icon: Plus },
        ],
      },
      {
        title: "Activités",
        url: "/activities",
        icon: Activity,
        items: [
          { title: "Toutes", url: "/activities" },
          { title: "Aujourd'hui", url: "/activities?view=aujourdhui" },
          { title: "À venir", url: "/activities?view=avenir" },
          { title: "Terminées", url: "/activities?view=terminees" },
        ],
      },
    ],
  },

  {
    label: "Espace",
    items: [
      {
        title: "Équipe",
        url: "/team",
        icon: Users,
      },
      {
        title: "Paramètres",
        url: "/settings",
        icon: Settings,
      },
    ],
  },

  {
    label: "Canaux et IA",
    items: [
      {
        title: "Canaux",
        url: "/settings/canaux",
        icon: Phone,
      },
    ],
  },
] as const
