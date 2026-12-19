import { useEffect, useRef, useState } from "react"
import { Link, useNavigate, useRouteContext } from "@tanstack/react-router"
import type { FormEvent, ReactNode } from "react"
import { BotIcon, CalendarIcon, CheckIcon, CopyIcon, CreditCardIcon, DownloadIcon, KeyRoundIcon, LockIcon, MailIcon, MegaphoneIcon, PlugZapIcon, SearchIcon, Trash2Icon, WebhookIcon } from "lucide-react"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { FaInstagram, FaLinkedinIn } from "react-icons/fa6"
import {
  SiFacebook,
  SiGmail,
  SiGoogle,
  SiGoogleads,
  SiGoogleanalytics,
  SiGoogledocs,
  SiGoogledrive,
  SiGooglesearchconsole,
  SiGooglesheets,
  SiGoogletagmanager,
  SiMeta,
  SiWhatsapp,
} from "react-icons/si"
import { Field, PageHeader, Pill, useAction } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDateTime } from "@/lib/format"
import {
  confirmMetaChoice,
  connectAgent,
  createApiKey,
  createWebhook,
  deleteApiKey,
  disconnectMeta,
  deleteWebhook,
  disableCalendar,
  disableLeadForm,
  enableCalendar,
  enableLeadForm,
  getMetaChoices,
  importContactsCsv,
  importMetaLeads,
  removeEmailSettings,
  saveEmailSettings,
  sendTestEmail,
  testWebhook,
  toggleWebhook,
} from "@/server/integrations"
import type { getIntegrations } from "@/server/integrations"
import { disableGoogleConversions, disconnectMetaConversions, enableGoogleConversions, getConversionSettings, saveMetaConversions, sendConversionsNow } from "@/server/ad-conversions"
import { disconnectGoogleCalendar, getGoogleCalendarStatus } from "@/server/gcal-fns"
import { confirmGoogleAnalyticsChoice, disconnectGoogleAnalytics, getGoogleAnalyticsChoices, getGoogleAnalyticsStatus } from "@/server/ganalytics-fns"
import { disableGoogleAdsStats, enableGoogleAdsStats, getGoogleAdsStatsSettings } from "@/server/google-ads-stats"
import { googleAdsScript } from "@/lib/google-ads-script"
import { disconnectKonnect, disconnectPaymentGateway, getKonnectSettings, getPaymentGateways, saveKonnect, savePaymentGateway } from "@/server/konnect"
import { disconnectKapso, refreshKapsoStatus, startKapsoConnect } from "@/server/kapso-fns"
import { disconnectComposio, startComposioConnect } from "@/server/composio-fns"
import type { ComposioToolkit } from "@/lib/composio-allowlist"
import type { MetaKind } from "@/server/util"

type Data = Awaited<ReturnType<typeof getIntegrations>>

function Card({ title, hint, icon, status, children }: { title: string; hint?: string; icon: ReactNode; status?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</div>
          <div>
            <h2 className="font-semibold">{title}</h2>
            {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          </div>
        </div>
        {status}
      </div>
      {children}
    </section>
  )
}

function CopyButton({ value }: { value: string }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setDone(true)
          toast.ok(t("int.copied"))
          setTimeout(() => setDone(false), 1500)
        } catch {
          toast.error(errorMessage(new Error("Copy failed")))
        }
      }}
    >
      {done ? <CheckIcon /> : <CopyIcon />}
      {done ? t("int.copied") : t("int.copy")}
    </Button>
  )
}

type PanelId = "email" | "outlook" | "calendar" | "webhooks" | "api" | "import" | "leads" | "whatsapp" | "kapso" | "kapsoWhatsapp" | "composio" | "composioToolkit" | "composioSheets" | "analytics" | "ga-site" | "googlelogin" | "social" | "metaFacebook" | "metaInstagram" | "metaWhatsapp" | "agent" | "googleads" | "konnect" | "metaAds" | "flouci" | "clictopay" | "conversions"

type CatalogItem = {
  id: string
  name: string
  desc: TKey
  icon: ReactNode
  color: string
  kind: "connect" | "included" | "soon"
  connected?: boolean
  panel?: PanelId
  toolkit?: ComposioToolkit
}

const Logo = ({ children }: { children: ReactNode }) => <span className="text-white [&_svg]:size-5">{children}</span>

function buildCatalog(data: Data): { title: TKey; items: CatalogItem[] }[] {
  const apiKeys = data.apiKeys ?? []
  const payGateways = data.payGateways ?? []
  const compBy = new Map((data.composio?.toolkits ?? []).map((t) => [t.id, t]))
  const compItem = (toolkit: ComposioToolkit, name: string, desc: TKey, icon: ReactNode, color: string): CatalogItem => ({
    id: toolkit,
    name,
    desc,
    icon,
    color,
    kind: "connect",
    connected: !!compBy.get(toolkit)?.connected,
    panel: "composioToolkit",
    toolkit,
  })
  // Propriétaire plateforme (Proodz) ou espace déjà relié en direct : garde Meta direct ; les clients SaaS passent par Kapso.
  const useDirectMetaWa = (data.platformAdmin && data.meta.enabled) || !!data.meta.connections.whatsapp
  const waItem: CatalogItem = useDirectMetaWa
    ? { id: "whatsapp", name: "WhatsApp", desc: "cat.desc.whatsapp", icon: <Logo><SiWhatsapp /></Logo>, color: "bg-[#25D366]", kind: "connect", connected: !!data.meta.connections.whatsapp, panel: "metaWhatsapp" }
    : data.kapso?.enabled
      ? { id: "whatsapp", name: "WhatsApp", desc: "cat.desc.whatsapp", icon: <Logo><SiWhatsapp /></Logo>, color: "bg-[#25D366]", kind: "connect", connected: data.kapso?.status === "connected", panel: "kapsoWhatsapp" }
      : { id: "whatsapp", name: "WhatsApp", desc: "cat.desc.whatsapp", icon: <Logo><SiWhatsapp /></Logo>, color: "bg-[#25D366]", kind: data.meta.enabled ? "connect" : "included", connected: !!data.meta.connections.whatsapp, panel: data.meta.enabled ? "metaWhatsapp" : "whatsapp" }

  return [
    {
      title: "cat.group.providers",
      items: [
        // Kapso est le fournisseur technique, mais l'utilisateur voit l'intégration métier WhatsApp.
        waItem,
      ],
    },
    {
      title: "cat.group.communication",
      items: [
        { id: "gmail", name: "Gmail", desc: "cat.desc.gmail", icon: <Logo><SiGmail /></Logo>, color: "bg-[#EA4335]", kind: "connect", connected: !!data.email || !!compBy.get("gmail")?.connected, panel: "email" },
        { ...compItem("outlook", "Outlook", "cat.desc.outlook", <Logo><MailIcon /></Logo>, "bg-[#0078D4]"), panel: "outlook" },
      ],
    },
    {
      title: "cat.group.calendar",
      items: [{ id: "calendar", name: "Google Calendar", desc: "cat.desc.gcal", icon: <Logo><CalendarIcon /></Logo>, color: "bg-[#1A73E8]", kind: "connect", connected: !!data.calendarToken || !!compBy.get("googlecalendar")?.connected, panel: "calendar" }],
    },
    {
      title: "cat.group.social",
      items: [
        compItem("linkedin", "LinkedIn", "cat.desc.linkedin", <Logo><FaLinkedinIn /></Logo>, "bg-[#0A66C2]"),
        { id: "facebook", name: "Facebook Page", desc: "cat.desc.facebook", icon: <Logo><SiFacebook /></Logo>, color: "bg-[#1877F2]", kind: "connect", connected: (data.platformAdmin && data.meta.enabled ? !!data.meta.connections.facebook : false) || !!compBy.get("facebook")?.connected || !!data.leadToken, panel: (data.platformAdmin && data.meta.enabled) || !!data.meta.connections.facebook || compBy.has("facebook") ? "metaFacebook" : "leads" },
        { id: "instagram", name: "Instagram", desc: "cat.desc.instagram", icon: <Logo><FaInstagram /></Logo>, color: "bg-[#E4405F]", kind: "connect", connected: (data.platformAdmin && data.meta.enabled ? !!data.meta.connections.instagram : false) || !!compBy.get("instagram")?.connected || !!data.leadToken, panel: (data.platformAdmin && data.meta.enabled) || !!data.meta.connections.instagram || compBy.has("instagram") ? "metaInstagram" : "leads" },
      ],
    },
    {
      title: "cat.group.google",
      items: [
        compItem("googledocs", "Google Docs", "cat.desc.googledocs", <Logo><SiGoogledocs /></Logo>, "bg-[#4285F4]"),
        compItem("googledrive", "Google Drive", "cat.desc.googledrive", <Logo><SiGoogledrive /></Logo>, "bg-[#0F9D58]"),
        compItem("googlesheets", "Google Sheets", "cat.desc.googlesheets", <Logo><SiGooglesheets /></Logo>, "bg-[#0F9D58]"),
        compItem("googlebusinessprofile", "Google Business Profile", "cat.desc.googlebusiness", <Logo><SiGoogle /></Logo>, "bg-[#4285F4]"),
        compItem("googlesearchconsole", "Google Search Console", "cat.desc.googlesearchconsole", <Logo><SiGooglesearchconsole /></Logo>, "bg-[#34A853]"),
        compItem("googletagmanager", "Google Tag Manager", "cat.desc.googletagmanager", <Logo><SiGoogletagmanager /></Logo>, "bg-[#246FDB]"),
      ],
    },
    {
      title: "cat.group.payments",
      items: [
        { id: "konnect", name: "Konnect", desc: "cat.desc.konnect", icon: <Logo><CreditCardIcon /></Logo>, color: "bg-[#00A651]", kind: "connect", connected: data.konnect, panel: "konnect" },
        { id: "flouci", name: "Flouci", desc: "cat.desc.flouci", icon: <Logo><CreditCardIcon /></Logo>, color: "bg-[#2BB673]", kind: "connect", connected: payGateways.includes("flouci"), panel: "flouci" },
        { id: "clictopay", name: "ClicToPay", desc: "cat.desc.clictopay", icon: <Logo><CreditCardIcon /></Logo>, color: "bg-[#C8102E]", kind: "connect", connected: payGateways.includes("clictopay"), panel: "clictopay" },
      ],
    },
    {
      title: "cat.group.ads",
      items: [
        compItem("metaads", "Meta Ads", "cat.desc.metaads", <Logo><SiMeta /></Logo>, "bg-[#0866FF]"),
        compItem("googleads", "Google Ads", "cat.desc.googleads", <Logo><SiGoogleads /></Logo>, "bg-[#4285F4]"),
        { id: "conversions", name: "Conversions (Meta + Google)", desc: "cat.desc.conversions", icon: <Logo><MegaphoneIcon /></Logo>, color: "bg-[#7C3AED]", kind: "connect", connected: data.conversionsOn, panel: "conversions" },
      ],
    },
    {
      title: "cat.group.ai",
      items: [{ id: "agent", name: "Agent IA (Oryxos)", desc: "cat.desc.agent", icon: <Logo><BotIcon /></Logo>, color: "bg-[#1084FE]", kind: "connect", connected: data.plan === "ia" && apiKeys.length > 0, panel: "agent" }],
    },
    {
      title: "cat.group.developers",
      items: [
        { id: "api", name: "API", desc: "cat.desc.api", icon: <Logo><KeyRoundIcon /></Logo>, color: "bg-[#17212B]", kind: "connect", connected: apiKeys.length > 0, panel: "api" },
        // Promis sur le site public (« Import depuis Excel ») : la seule entrée vers l'import de contacts.
        { id: "csv", name: "Import CSV", desc: "cat.desc.csv", icon: <Logo><PlugZapIcon /></Logo>, color: "bg-[#6B7B86]", kind: "included", panel: "import" },
      ],
    },
    {
      title: "cat.group.analytics",
      items: [
        { id: "ga", name: "Google Analytics", desc: "cat.desc.ga", icon: <Logo><SiGoogleanalytics /></Logo>, color: "bg-[#E37400]", kind: "included", panel: "analytics" },
        { id: "ga-site", name: "Google Analytics", desc: "cat.desc.gasite", icon: <Logo><SiGoogleanalytics /></Logo>, color: "bg-[#F9AB00]", kind: "connect", connected: data.gaConnected || !!compBy.get("googleanalytics")?.connected, panel: "ga-site" },
      ],
    },
  ]
}

function InfoPanel({ title, lines }: { title: string; lines: string[] }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <ul className="grid gap-2 text-sm text-muted-foreground">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </section>
  )
}

function PanelContent({ id, data, item }: { id: PanelId; data: Data; item?: CatalogItem }) {
  const { t } = useI18n()
  const compOf = (tk: ComposioToolkit) => data.composio?.toolkits?.find((x) => x.id === tk)
  switch (id) {
    case "email": {
      const comp = compOf("gmail")
      return (
        <div className="grid gap-5">
          {comp && !data.platformAdmin && <ComposioToolkitCard item={comp} owner={data.owner} />}
          {(data.platformAdmin || !comp) && <GmailPanel data={data} />}
          {comp && !data.platformAdmin && <EmailCard data={data} />}
        </div>
      )
    }
    case "outlook": {
      const comp = compOf("outlook")
      return (
        <div className="grid gap-5">
          {comp && !data.platformAdmin && <ComposioToolkitCard item={comp} owner={data.owner} />}
          {!comp && <EmailCard data={data} />}
        </div>
      )
    }
    case "calendar": {
      const comp = compOf("googlecalendar")
      return (
        <div className="grid gap-5">
          {comp && !data.platformAdmin ? <ComposioToolkitCard item={comp} owner={data.owner} /> : <GoogleCalendarCard />}
          <CalendarCard data={data} />
        </div>
      )
    }
    case "webhooks":
      return <WebhooksCard data={data} />
    case "api":
      return (
        <div className="grid gap-5">
          <ApiCard data={data} />
          <WebhooksCard data={data} />
        </div>
      )
    case "import":
      return <ImportCard />
    case "agent":
      return <AgentCard data={data} />
    case "googleads":
      return (
        <div className="grid gap-5">
          <GoogleAdsStatsCard />
          <GoogleAdsCard data={data} />
        </div>
      )
    case "conversions":
      return <ConversionsCard />
    case "flouci":
      return <GatewayCard provider="flouci" />
    case "clictopay":
      return <GatewayCard provider="clictopay" />
    case "konnect":
      return <KonnectCard />
    case "metaAds":
      return (
        <div className="grid gap-5">
          {compOf("metaads") && !data.platformAdmin ? <ComposioToolkitCard item={compOf("metaads")!} owner={data.owner} /> : <MetaPanel kind="ads" data={data} />}
          {data.meta.connections.ads && (
            <Link to="/ads" className={`${buttonVariants({ variant: "outline" })} w-fit`} data-testid="ads-open">
              {t("ads.open")}
            </Link>
          )}
        </div>
      )
    case "leads":
      return (
        <div className="grid gap-5">
          <InfoPanel title={t("cat.directSoon.title")} lines={[t("cat.directSoon.text")]} />
          <LeadFormCard data={data} />
          <MarketingInfoCard />
        </div>
      )
    case "metaFacebook":
    case "metaInstagram": {
      const kind: MetaKind = id === "metaFacebook" ? "facebook" : "instagram"
      const comp = compOf(kind)
      return (
        <div className="grid gap-5">
          {comp && !data.platformAdmin ? <ComposioToolkitCard item={comp} owner={data.owner} /> : <MetaPanel kind={kind} data={data} />}
          <LeadFormCard data={data} />
          <MarketingInfoCard />
        </div>
      )
    }
    case "metaWhatsapp":
      return (
        <div className="grid gap-5">
          <MetaPanel kind="whatsapp" data={data} />
          <InfoPanel title={t("mkt.wa.title")} lines={[t("mkt.wa.hint"), t("mkt.wa.where")]} />
        </div>
      )
    case "kapsoWhatsapp":
    case "kapso":
      return (
        <div className="grid gap-5">
          <KapsoWhatsappCard data={data} />
          <InfoPanel title={t("mkt.wa.title")} lines={[t("mkt.wa.hint"), t("mkt.wa.where")]} />
        </div>
      )
    case "composio":
      return <ComposioProviderCard data={data} />
    case "composioToolkit": {
      const comp = item?.toolkit ? compOf(item.toolkit) : undefined
      if (comp) return <ComposioToolkitCard item={comp} owner={data.owner} />
      return (
        <InfoPanel
          title={item?.name ?? "Intégration"}
          lines={[
            "Cette connexion n'est pas encore activée sur le serveur. L'administrateur doit activer ce connecteur Composio avant le premier clic.",
          ]}
        />
      )
    }
    case "composioSheets": {
      const comp = compOf("googlesheets")
      return comp ? <ComposioToolkitCard item={comp} owner={data.owner} /> : <ImportCard />
    }
    case "whatsapp":
      return <InfoPanel title={t("mkt.wa.title")} lines={[t("cat.directSoon.wa"), t("mkt.wa.hint"), t("mkt.wa.where")]} />
    case "social":
      return <InfoPanel title={t("mkt.social.title")} lines={[t("mkt.social.hint")]} />
    case "analytics":
      return <InfoPanel title="Google Analytics" lines={[t("cat.info.ga1"), t("cat.info.ga2")]} />
    case "ga-site": {
      const comp = compOf("googleanalytics")
      return comp && !data.platformAdmin ? <ComposioToolkitCard item={comp} owner={data.owner} /> : <GoogleAnalyticsCard />
    }
    case "googlelogin":
      return <InfoPanel title={t("cat.info.gl.title")} lines={[data.googleLogin ? t("cat.info.gl.on") : t("cat.info.gl.off"), t("cat.info.gl.steps")]} />
  }
}

export function Integrations({
  data,
  gmailStatus,
  metaStatus,
  metaKind,
  metaChoice,
  gaStatus,
  gaChoiceToken,
  kapsoStatus,
  composioStatus,
}: {
  data: Data
  gmailStatus?: string
  metaStatus?: string
  metaKind?: string
  metaChoice?: string
  gaStatus?: string
  gaChoiceToken?: string
  kapsoStatus?: string
  composioStatus?: string
}) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { session } = useRouteContext({ from: "/_app" })
  const [q, setQ] = useState("")
  const [open, setOpen] = useState<CatalogItem | null>(null)
  const [choosing, setChoosing] = useState<Awaited<ReturnType<typeof getMetaChoices>> & { choice: string }>()
  const [gaChoosing, setGaChoosing] = useState<{ options: Awaited<ReturnType<typeof getGoogleAnalyticsChoices>>["options"]; choice: string }>()

  // Retour de la page de connexion Google : message, puis on ouvre Gmail pour montrer le résultat.
  // Retour de la page de connexion de Meta : message, puis on ouvre la fenêtre de la plateforme concernée.
  // Si le compte gère plusieurs Pages / numéros / comptes publicitaires, Meta ne choisit rien : on affiche la liste pour que l'utilisateur choisisse le bon.
  const metaHandled = useRef<string | null>(null)
  useEffect(() => {
    const key = metaStatus ? `${metaStatus}:${metaKind}` : null
    if (!metaStatus || metaHandled.current === key) return
    metaHandled.current = key
    const kind = (metaKind && metaKind in META_LABEL ? metaKind : "facebook") as MetaKind
    const name = META_LABEL[kind]
    if (metaStatus === "choose" && metaChoice) {
      const choice = metaChoice
      getMetaChoices({ data: { choice } })
        .then((r) => setChoosing({ ...r, choice }))
        .catch(() => toast.error(t("int.meta.choose.error")))
    } else {
      const msg: Record<string, TKey> = { connected: "int.meta.connected", denied: "int.meta.denied", error: "int.meta.error", noaccount: "int.meta.noAccount", unavailable: "int.meta.unavailable", forbidden: "int.ownerOnly" }
      const k = msg[metaStatus]
      if (k) (metaStatus === "connected" ? toast.ok : toast.error)(t(k, { name }))
      if (metaStatus === "connected") setOpen(buildCatalog(data).flatMap((g) => g.items).find((i) => i.id === kind) ?? null)
    }
    void navigate({ to: "/integrations", search: {}, replace: true }).then(() => {
      metaHandled.current = null
    })
  }, [metaStatus])

  const handled = useRef<string | null>(null)
  useEffect(() => {
    if (!gmailStatus || handled.current === gmailStatus) return
    handled.current = gmailStatus
    const msg: Record<string, TKey> = { connected: "int.gmail.connected", denied: "int.gmail.denied", error: "int.gmail.error", unavailable: "int.gmail.unavailable", forbidden: "int.ownerOnly" }
    const key = msg[gmailStatus]
    if (key) (gmailStatus === "connected" ? toast.ok : toast.error)(t(key))
    if (gmailStatus === "connected") setOpen(buildCatalog(data).flatMap((g) => g.items).find((i) => i.id === "gmail") ?? null)
    void navigate({ to: "/integrations", search: {}, replace: true }).then(() => {
      handled.current = null
    })
  }, [gmailStatus])

  // Retour de la connexion Google Analytics : « choose » ouvre la liste des propriétés (compte avec plusieurs sites).
  const gaHandled = useRef<string | null>(null)
  useEffect(() => {
    const key = gaStatus ? `${gaStatus}:${gaChoiceToken ?? ""}` : null
    if (!gaStatus || gaHandled.current === key) return
    gaHandled.current = key
    if (gaStatus === "choose" && gaChoiceToken) {
      const choice = gaChoiceToken
      getGoogleAnalyticsChoices({ data: { choice } })
        .then((r) => setGaChoosing({ options: r.options, choice }))
        .catch(() => toast.error(t("int.ga.choose.error")))
    } else {
      const msg: Record<string, TKey> = { connected: "int.ga.connected", error: "int.ga.error", unavailable: "int.gmail.unavailable", forbidden: "int.ownerOnly", noproperty: "int.ga.noproperty" }
      const k = msg[gaStatus]
      if (k) (gaStatus === "connected" ? toast.ok : toast.error)(t(k))
      if (gaStatus === "connected") setOpen(buildCatalog(data).flatMap((g) => g.items).find((i) => i.id === "ga-site") ?? null)
    }
    void navigate({ to: "/integrations", search: {}, replace: true }).then(() => {
      gaHandled.current = null
    })
  }, [gaStatus])

  const kapsoHandled = useRef<string | null>(null)
  useEffect(() => {
    if (!kapsoStatus || kapsoHandled.current === kapsoStatus) return
    kapsoHandled.current = kapsoStatus
    if (kapsoStatus === "connected") {
      toast.ok("WhatsApp Business connecté avec succès.")
      setOpen(buildCatalog(data).flatMap((g) => g.items).find((i) => i.id === "whatsapp") ?? null)
    } else if (kapsoStatus === "pending") {
      toast.ok("Connexion WhatsApp en cours de validation…")
    } else {
      toast.error("La connexion WhatsApp n'a pas pu aboutir. Réessayez.")
    }
    void navigate({ to: "/integrations", search: {}, replace: true }).then(() => {
      kapsoHandled.current = null
    })
  }, [kapsoStatus])

  const composioHandled = useRef<string | null>(null)
  useEffect(() => {
    if (!composioStatus || composioHandled.current === composioStatus) return
    composioHandled.current = composioStatus
    if (composioStatus === "connected") toast.ok("Intégration connectée avec succès.")
    else if (composioStatus === "pending") toast.ok("Connexion en cours de finalisation…")
    else toast.error("La connexion n'a pas pu aboutir. Réessayez.")
    void navigate({ to: "/integrations", search: {}, replace: true }).then(() => {
      composioHandled.current = null
    })
  }, [composioStatus])

  // Cachées tant qu'elles ne sont pas de vraies connexions directes ou activées dans la liste blanche Composio.
  const visibleIds = new Set([
    "whatsapp",
    "gmail",
    "outlook",
    "calendar",
    "googledocs",
    "googledrive",
    "googlesheets",
    "googlebusinessprofile",
    "googlesearchconsole",
    "googletagmanager",
    "ga-site",
    "googleads",
    "metaads",
    "facebook",
    "instagram",
    "linkedin",
    "api",
    "csv",
    ...(session.platformAdmin ? ["agent"] : []),
  ])
  // Anciennes règles de masquage remplacées par visibleIds.
    // Ces anciens écrans sont remplacés par les connecteurs officiels Kapso et Composio ci-dessus.
  const groups = buildCatalog(data)
    .filter((g) => g.title !== "cat.group.ai" || session.platformAdmin)
    .map((g) => ({ ...g, items: g.items.filter((i) => visibleIds.has(i.id)) }))
    .map((g) => ({ ...g, items: g.items.filter((i) => !q.trim() || `${i.name} ${t(i.desc)}`.toLowerCase().includes(q.trim().toLowerCase())) }))
    .filter((g) => g.items.length > 0)

  return (
    <div className="grid gap-6 p-4 lg:p-6">
      <PageHeader title={t("int.title")} description={t("int.subtitle")} />
      {(data.integrationErrors ?? []).length > 0 && (
        <section className="grid gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4" role="alert" data-testid="integration-status-error">
          <p className="font-medium">{t("int.status.error.title")}</p>
          <ul className="grid gap-1 text-sm text-muted-foreground">
            {(data.integrationErrors ?? []).map((error) => <li key={error}>{error}</li>)}
          </ul>
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => window.location.reload()}>
            {t("int.status.error.retry")}
          </Button>
        </section>
      )}
      {!data.owner && <p className="rounded-lg border bg-muted/40 px-4 py-2 text-sm text-muted-foreground">{t("int.ownerOnly")}</p>}
      <div className="relative max-w-md">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label={t("cat.search")} placeholder={t("cat.search")} value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
      </div>
      {groups.length === 0 && <p className="text-sm text-muted-foreground">{t("cat.none")}</p>}
      {groups.map((g) => (
        <section key={g.title} aria-label={t(g.title)}>
          <h2 className="mb-3 text-sm font-semibold">{t(g.title)}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {g.items.map((i) => {
              const soon = i.kind === "soon"
              return (
                <div key={i.id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                  <div className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${i.color}`}>{i.icon}</div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                      {i.name}
                      {i.connected && <span className="size-2 shrink-0 rounded-full bg-emerald-500" title={t("int.connected")} />}
                    </p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{t(i.desc)}</p>
                  </div>
                  {soon ? (
                    <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">{t("int.soon.badge")}</span>
                  ) : (
                    <Button
                      variant={i.kind === "included" ? "ghost" : "secondary"}
                      size="sm"
                      className="shrink-0 rounded-full"
                      aria-label={`${i.name} — ${i.kind === "included" ? t("cat.included") : i.connected ? t("cat.configure") : t("cat.connect")}`}
                      onClick={() => setOpen(i)}
                    >
                      {i.kind === "included" ? t("cat.included") : i.connected ? t("cat.configure") : t("cat.connect")}
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{open?.name}</DialogTitle>
            <DialogDescription>{open ? t(open.desc) : ""}</DialogDescription>
          </DialogHeader>
          {open?.panel && (
            <div className="min-w-0">
            <PanelContent id={open.panel} data={data} item={open} />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <MetaChooseDialog choosing={choosing} onClose={() => setChoosing(undefined)} />
      <GaChooseDialog choosing={gaChoosing} onClose={() => setGaChoosing(undefined)} />
    </div>
  )
}

/** Écran affiché quand le compte qui vient de se connecter gère plusieurs Pages / numéros / comptes publicitaires (cas d'une agence) : il faut choisir lequel relier à cet espace. */
function MetaChooseDialog({ choosing, onClose }: { choosing?: Awaited<ReturnType<typeof getMetaChoices>> & { choice: string }; onClose: () => void }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const name = choosing ? META_LABEL[choosing.kind] : ""
  return (
    <Dialog open={!!choosing} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("int.meta.choose.title")}</DialogTitle>
          <DialogDescription>{choosing ? t(`int.meta.choose.desc.${choosing.kind}`) : ""}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {choosing?.options.map((o) => (
            <Button
              key={o.id}
              type="button"
              variant="outline"
              className="h-auto justify-between gap-3 py-2.5 text-left"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await confirmMetaChoice({ data: { choice: choosing.choice, id: o.id } })
                  onClose()
                }, t("int.meta.connected", { name }))
              }
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{o.label}</span>
                {o.sublabel && <span className="block truncate text-xs text-muted-foreground">{o.sublabel}</span>}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{t("int.meta.choose.pick")}</span>
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function GaChooseDialog({ choosing, onClose }: { choosing?: { options: Awaited<ReturnType<typeof getGoogleAnalyticsChoices>>["options"]; choice: string }; onClose: () => void }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  return (
    <Dialog open={!!choosing} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("int.ga.choose.title")}</DialogTitle>
          <DialogDescription>{t("int.ga.choose.desc")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {choosing?.options.map((o) => (
            <Button
              key={o.id}
              type="button"
              variant="outline"
              className="h-auto justify-between gap-3 py-2.5 text-left"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await confirmGoogleAnalyticsChoice({ data: { choice: choosing.choice, id: o.id } })
                  onClose()
                }, t("int.ga.connected"))
              }
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{o.label}</span>
                {o.sublabel && <span className="block truncate text-xs text-muted-foreground">{o.sublabel}</span>}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{t("int.meta.choose.pick")}</span>
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Statistiques du site du client (GA4) : visiteurs, pages vues, pages les plus consultées, dans le CRM. */
function GoogleAnalyticsCard() {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [st, setSt] = useState<Awaited<ReturnType<typeof getGoogleAnalyticsStatus>> | null>(null)
  const load = () => getGoogleAnalyticsStatus().then(setSt)
  useEffect(() => {
    void load()
  }, [])
  if (!st) return null
  return (
    <Card
      title={t("gasite.title")}
      hint={t("gasite.hint")}
      icon={<SiGoogleanalytics className="size-4" />}
      status={<Pill tone={st.connected ? "green" : "neutral"}>{st.connected ? t("int.connected") : t("int.notConnected")}</Pill>}
    >
      {!st.owner ? (
        <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
      ) : st.connected ? (
        <div className="grid gap-3" data-testid="gasite-ready">
          <p className="text-sm font-medium">{t("gasite.connectedAs", { email: st.email, property: st.propertyName })}</p>
          <div className="flex flex-wrap gap-2">
            <Link to="/site-stats" className={`${buttonVariants({ variant: "outline" })} w-fit`} data-testid="gasite-open">
              {t("gasite.open")}
            </Link>
            <Button variant="outline" disabled={busy} onClick={async () => (await run(() => disconnectGoogleAnalytics(), t("gasite.disconnected"))) && (await load())}>
              {t("gasite.disconnect")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3">
          <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
            <li>{t("gasite.what1")}</li>
            <li>{t("gasite.what2")}</li>
          </ul>
          <a href="/api/integrations/ganalytics/start" className={`${buttonVariants({ variant: "default" })} w-fit`} data-testid="gasite-connect">
            {t("gasite.connect")}
          </a>
        </div>
      )}
    </Card>
  )
}

function MetaSetupGuide() {
  const { t } = useI18n()
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const uri = `${origin}/api/integrations/meta/callback`
  return (
    <section className="grid gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4 text-sm" aria-label={t("int.meta.guide.title")}>
      <h3 className="font-semibold">{t("int.meta.guide.title")}</h3>
      <ol className="grid list-decimal gap-2 pl-5">
        <li>{t("int.meta.guide.s1")}</li>
        <li>{t("int.meta.guide.s2")}</li>
        <li>
          {t("int.meta.guide.s3")}
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 text-xs">{uri}</code>
            <CopyButton value={uri} />
          </div>
        </li>
        <li>{t("int.meta.guide.s4")}</li>
        <li>
          {t("int.meta.guide.s5")}
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 text-xs">{`${origin}/api/meta/webhook`}</code>
            <CopyButton value={`${origin}/api/meta/webhook`} />
          </div>
        </li>
      </ol>
    </section>
  )
}

const META_LABEL = { facebook: "Facebook", instagram: "Instagram", whatsapp: "WhatsApp", ads: "Meta Ads" } as const

function MetaPanel({ kind, data }: { kind: MetaKind; data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const { session } = useRouteContext({ from: "/_app" })
  const name = META_LABEL[kind]
  const conn = data.meta.connections[kind]
  const dis = !data.owner || busy
  return (
    <div className="grid min-w-0 gap-5">
      <Card title={name} hint={t("int.meta.how")} icon={<PlugZapIcon className="size-4" />} status={<Pill tone={conn ? "green" : "neutral"}>{conn ? t("int.connected") : t("int.notConnected")}</Pill>}>
        {conn ? (
          <div className="grid gap-3">
            <p className="text-sm font-medium">{t("int.meta.connectedAs", { account: conn.name })}</p>
            {conn.detail && <p className="text-xs text-muted-foreground">{conn.detail}</p>}
            <div className="grid gap-1 rounded-lg border bg-muted/40 px-3 py-2 text-sm" data-testid="meta-today">
              <p className="font-medium">{t("int.meta.today")}</p>
              <p className="text-muted-foreground">{t(`int.meta.today.${kind}`)}</p>
              {kind !== "whatsapp" && <p className="text-xs text-muted-foreground">{t("int.meta.soon")}</p>}
            </div>
            {kind !== "whatsapp" && <MetaLeadsImport />}
            <div>
              <Button type="button" variant="outline" disabled={dis} onClick={() => run(() => disconnectMeta({ data: { kind } }), t("int.meta.disconnected", { name }))}>
                {t("int.meta.disconnect", { name })}
              </Button>
            </div>
          </div>
        ) : !data.owner ? (
          <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
        ) : data.meta.enabled ? (
          <div className="grid gap-3">
            <a href={`/api/integrations/meta/start?kind=${kind}`} className={`${buttonVariants({ size: "lg" })} w-fit`}>
              {t("int.meta.connectCta", { name })}
            </a>
            <p className="text-xs text-muted-foreground">{t("int.meta.privacy")}</p>
          </div>
        ) : (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">{t("int.meta.unavailable")}</p>
        )}
      </Card>
      {!conn && !data.meta.enabled && session.platformAdmin && <MetaSetupGuide />}
    </div>
  )
}

function GoogleSetupGuide() {
  const { t } = useI18n()
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const uris = [`${origin}/api/integrations/gmail/callback`, `${origin}/api/auth/callback/google`]
  return (
    <section className="grid gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4 text-sm" aria-label={t("int.gmail.guide.title")}>
      <h3 className="font-semibold">{t("int.gmail.guide.title")}</h3>
      <ol className="grid list-decimal gap-2 pl-5">
        <li>{t("int.gmail.guide.s1")}</li>
        <li>{t("int.gmail.guide.s2")}</li>
        <li>
          {t("int.gmail.guide.s3")}
          <div className="mt-2 grid gap-1.5">
            {uris.map((u) => (
              <div key={u} className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 text-xs">{u}</code>
                <CopyButton value={u} />
              </div>
            ))}
          </div>
        </li>
        <li>{t("int.gmail.guide.s4")}</li>
      </ol>
    </section>
  )
}

function GmailPanel({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const { session } = useRouteContext({ from: "/_app" })
  const e = data.email
  const gmail = e?.provider === "gmail"
  const [testTo, setTestTo] = useState("")
  const dis = !data.owner || busy
  return (
    <div className="grid min-w-0 gap-5">
      <Card
        title="Gmail"
        hint={t("int.gmail.how")}
        icon={<MailIcon className="size-4" />}
        status={<Pill tone={gmail ? "green" : "neutral"}>{gmail ? t("int.connected") : t("int.notConnected")}</Pill>}
      >
        {gmail && e ? (
          <div className="grid gap-4">
            <p className="text-sm font-medium">{t("int.gmail.connectedAs", { email: e.oauthEmail })}</p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label={t("int.email.testTo")} htmlFor="gmail-test" className="min-w-64 flex-1">
                <Input id="gmail-test" type="email" value={testTo} onChange={(ev) => setTestTo(ev.target.value)} disabled={dis} />
              </Field>
              <Button type="button" variant="outline" disabled={dis || !testTo} onClick={() => run(() => sendTestEmail({ data: { to: testTo } }), t("int.email.testSent"))}>
                {t("int.email.testSend")}
              </Button>
            </div>
            <div>
              <Button type="button" variant="outline" disabled={dis} onClick={() => run(() => removeEmailSettings(), t("int.gmail.disconnected"))}>
                {t("int.gmail.disconnect")}
              </Button>
            </div>
          </div>
        ) : !data.owner ? (
          <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
        ) : data.googleLogin ? (
          <div className="grid gap-3">
            <a href="/api/integrations/gmail/start" className={`${buttonVariants({ size: "lg" })} w-fit`}>
              <SiGoogle /> {t("int.gmail.connectCta")}
            </a>
            <p className="text-xs text-muted-foreground">{t("int.gmail.privacy")}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("int.email.hint")}</p>
        )}
      </Card>
      {!gmail && !data.googleLogin && session.platformAdmin && <GoogleSetupGuide />}
      {!gmail && !data.googleLogin && <EmailCard data={data} />}
      {!gmail && data.googleLogin && (
        <details className="rounded-xl border bg-card p-4">
          <summary className="cursor-pointer text-sm font-medium">{t("int.gmail.advanced")}</summary>
          <div className="mt-4">
            <EmailCard data={data} />
          </div>
        </details>
      )}
    </div>
  )
}

function EmailCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const e = data.email
  const [f, setF] = useState({
    host: e?.host ?? "",
    port: String(e?.port ?? 587),
    secure: e?.secure ?? false,
    username: e?.username ?? "",
    password: "",
    fromName: e?.fromName ?? "",
    fromEmail: e?.fromEmail ?? "",
  })
  const [testTo, setTestTo] = useState("")
  const set = (k: "host" | "port" | "username" | "fromName" | "fromEmail") => (ev: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: ev.target.value }))
  const dis = !data.owner || busy

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    return run(
      async () => {
        await saveEmailSettings({ data: { host: f.host, port: Number(f.port), secure: f.secure, username: f.username, password: f.password, fromName: f.fromName, fromEmail: f.fromEmail } })
        setF((x) => ({ ...x, password: "" }))
      },
      t("int.email.saved"),
    )
  }

  return (
    <Card
      title={t("int.email.title")}
      hint={t("int.email.hint")}
      icon={<MailIcon className="size-4" />}
      status={<Pill tone={e ? "green" : "neutral"}>{e ? t("int.connected") : t("int.notConnected")}</Pill>}
    >
      <form onSubmit={submit} className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={dis} onClick={() => setF((x) => ({ ...x, host: "smtp.gmail.com", port: "587", secure: false }))}>
            {t("int.email.gmailPreset")}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={dis} onClick={() => setF((x) => ({ ...x, host: "smtp.office365.com", port: "587", secure: false }))}>
            {t("int.email.outlookPreset")}
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label={t("int.email.host")} htmlFor="smtp-host">
            <Input id="smtp-host" value={f.host} onChange={set("host")} placeholder="smtp.office365.com" required disabled={dis} />
          </Field>
          <Field label={t("int.email.port")} htmlFor="smtp-port">
            <Input id="smtp-port" type="number" value={f.port} onChange={set("port")} required disabled={dis} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.secure} disabled={dis} onChange={(ev) => setF((x) => ({ ...x, secure: ev.target.checked }))} />
          {t("int.email.secure")}
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("int.email.username")} htmlFor="smtp-user">
            <Input id="smtp-user" value={f.username} onChange={set("username")} autoComplete="off" disabled={dis} />
          </Field>
          <Field label={t("int.email.password")} htmlFor="smtp-pass">
            <PasswordInput id="smtp-pass" value={f.password} onChange={(ev) => setF((x) => ({ ...x, password: ev.target.value }))} placeholder={e?.hasPassword ? t("int.email.passwordKept") : ""} autoComplete="new-password" disabled={dis} />
          </Field>
          <Field label={t("int.email.fromName")} htmlFor="smtp-from-name">
            <Input id="smtp-from-name" value={f.fromName} onChange={set("fromName")} disabled={dis} />
          </Field>
          <Field label={t("int.email.fromEmail")} htmlFor="smtp-from">
            <Input id="smtp-from" type="email" value={f.fromEmail} onChange={set("fromEmail")} required disabled={dis} />
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">{t("int.email.presetHint")}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={dis}>
            {t("int.email.save")}
          </Button>
          {e && (
            <Button type="button" variant="outline" disabled={dis} onClick={() => run(() => removeEmailSettings(), t("int.email.removed"))}>
              {t("int.email.remove")}
            </Button>
          )}
        </div>
      </form>
      {e && (
        <div className="mt-5 grid gap-2 border-t pt-4">
          <h3 className="text-sm font-medium">{t("int.email.testTitle")}</h3>
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("int.email.testTo")} htmlFor="smtp-test" className="min-w-64 flex-1">
              <Input id="smtp-test" type="email" value={testTo} onChange={(ev) => setTestTo(ev.target.value)} disabled={dis} />
            </Field>
            <Button type="button" variant="outline" disabled={dis || !testTo} onClick={() => run(() => sendTestEmail({ data: { to: testTo } }), t("int.email.testSent"))}>
              {t("int.email.testSend")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

export function CalendarCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const url = data.calendarToken && typeof window !== "undefined" ? `${window.location.origin}/api/calendar/${data.calendarToken}.ics` : ""
  return (
    <Card
      title={t("int.cal.title")}
      hint={t("int.cal.hint")}
      icon={<CalendarIcon className="size-4" />}
      status={<Pill tone={url ? "green" : "neutral"}>{url ? t("int.active") : t("int.notConnected")}</Pill>}
    >
      {url ? (
        <div className="grid gap-3">
          <Field label={t("int.cal.url")} htmlFor="ics-url">
            <div className="flex gap-2">
              <Input id="ics-url" readOnly value={url} onFocus={(ev) => ev.target.select()} />
              <CopyButton value={url} />
            </div>
          </Field>
          <p className="text-xs text-muted-foreground">{t("int.cal.warn")}</p>
          <p className="text-xs text-muted-foreground">{t("int.cal.how")}</p>
          {data.owner && (
            <div className="flex gap-2">
              <Button variant="outline" disabled={busy} onClick={() => run(() => enableCalendar(), t("int.cal.enabled"))}>
                {t("int.cal.regenerate")}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => run(() => disableCalendar(), t("int.cal.disabled"))}>
                {t("int.cal.disable")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Button disabled={!data.owner || busy} onClick={() => run(() => enableCalendar(), t("int.cal.enabled"))}>
          {t("int.cal.enable")}
        </Button>
      )}
    </Card>
  )
}

function WebhooksCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [url, setUrl] = useState("")
  const [events, setEvents] = useState<string[]>(data.events)
  const dis = !data.owner || busy
  const evLabel = (ev: string) => t(`int.event.${ev}` as TKey)

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    return run(async () => {
      await createWebhook({ data: { url, events: events as never } })
      setUrl("")
    }, t("int.wh.added"))
  }

  return (
    <div className="grid gap-5">
      <Card title={t("int.wh.title")} hint={t("int.wh.hint")} icon={<WebhookIcon className="size-4" />}>
        {data.owner && (
          <form onSubmit={submit} className="grid gap-3">
            <Field label={t("int.wh.url")} htmlFor="wh-url">
              <Input id="wh-url" type="url" value={url} onChange={(ev) => setUrl(ev.target.value)} placeholder="https://hooks.zapier.com/…" required disabled={dis} />
            </Field>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1 text-sm font-medium">{t("int.wh.events")}</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                {data.events.map((ev) => (
                  <label key={ev} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={events.includes(ev)}
                      onChange={(e) => setEvents((cur) => (e.target.checked ? [...cur, ev] : cur.filter((x) => x !== ev)))}
                    />
                    {evLabel(ev)}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <Button type="submit" disabled={dis}>
                {t("int.wh.add")}
              </Button>
            </div>
          </form>
        )}
        <div className="mt-4 grid gap-3">
          {(data.webhooks ?? []).length === 0 && <p className="text-sm text-muted-foreground">{t("int.wh.empty")}</p>}
          {(data.webhooks ?? []).map((h) => (
            <div key={h.id} className="grid gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm">{h.url}</p>
                  <p className="text-xs text-muted-foreground">{h.events.map(evLabel).join(" · ")}</p>
                </div>
                <Pill tone={h.active ? "green" : "neutral"}>{h.active ? t("int.active") : t("int.inactive")}</Pill>
              </div>
              {h.secret && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{t("int.wh.secret")} :</span>
                  <code className="rounded bg-muted px-1.5 py-0.5">{h.secret}</code>
                  <CopyButton value={h.secret} />
                </div>
              )}
              {data.owner && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => testWebhook({ data: { id: h.id } }), t("int.wh.tested"))}>
                    {t("int.wh.test")}
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => toggleWebhook({ data: { id: h.id, active: !h.active } }))}>
                    {h.active ? t("int.wh.pause") : t("int.wh.resume")}
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => deleteWebhook({ data: { id: h.id } }))}>
                    <Trash2Icon />
                    {t("int.delete")}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t("int.wh.signatureHint")}</p>
      </Card>
      <section className="rounded-xl border bg-card p-5">
        <h3 className="mb-3 font-semibold">{t("int.wh.deliveries")}</h3>
        {(data.deliveries ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("int.wh.noDeliveries")}</p>
        ) : (
          <ul className="divide-y text-sm">
            {(data.deliveries ?? []).map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                <span>{d.event === "test.ping" ? "test" : evLabel(d.event)}</span>
                <span className="flex items-center gap-2 text-muted-foreground">
                  {d.error && d.statusCode === null ? d.error : d.statusCode}
                  <Pill tone={d.ok ? "green" : "red"}>{d.ok ? "OK" : "KO"}</Pill>
                  <time className="text-xs">{new Date(d.createdAt).toLocaleString()}</time>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function ApiCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [name, setName] = useState("")
  const [access, setAccess] = useState<"read" | "write">("write")
  const [fresh, setFresh] = useState<string | null>(null)
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const dis = !data.owner || busy

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    return run(async () => {
      const res = await createApiKey({ data: { name, access } })
      setFresh(res.key)
      setName("")
    }, t("int.api.created"))
  }

  const example = `curl ${origin}/api/v1/contacts \\\n  -H "Authorization: Bearer ${fresh ?? "fp_..."}"`

  return (
    <div className="grid min-w-0 gap-5">
      <Card title={t("int.api.title")} hint={t("int.api.hint")} icon={<KeyRoundIcon className="size-4" />}>
        {data.owner && (
          <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
            <Field label={t("int.api.name")} htmlFor="api-name" className="min-w-64 flex-1">
              <Input id="api-name" value={name} onChange={(ev) => setName(ev.target.value)} required disabled={dis} />
            </Field>
            <Field label={t("int.api.access")} htmlFor="api-access">
              <select id="api-access" className="h-9 rounded-md border bg-background px-2 text-sm" value={access} disabled={dis} onChange={(ev) => setAccess(ev.target.value as "read" | "write")}>
                <option value="write">{t("int.api.access.write")}</option>
                <option value="read">{t("int.api.access.read")}</option>
              </select>
            </Field>
            <Button type="submit" disabled={dis}>
              {t("int.api.create")}
            </Button>
          </form>
        )}
        {fresh && (
          <div className="mt-3 grid gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <p className="text-sm font-medium">{t("int.api.showOnce")}</p>
            <div className="flex gap-2">
              <Input readOnly value={fresh} aria-label={t("int.api.title")} onFocus={(ev) => ev.target.select()} className="font-mono" />
              <CopyButton value={fresh} />
            </div>
          </div>
        )}
        <ul className="mt-4 divide-y text-sm">
          {(data.apiKeys ?? []).length === 0 && <li className="py-2 text-muted-foreground">{t("int.api.empty")}</li>}
          {(data.apiKeys ?? []).map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="flex items-center gap-2 font-medium">
                  {k.name}
                  <Pill tone={k.scopes.includes("write") ? "amber" : "blue"}>{k.scopes.includes("write") ? t("int.api.access.writeShort") : t("int.api.access.readShort")}</Pill>
                </p>
                <p className="text-xs text-muted-foreground">
                  <code>{k.prefix}…</code> · {t("int.api.lastUsed")} : {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : t("int.api.never")}
                </p>
              </div>
              {data.owner && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => deleteApiKey({ data: { id: k.id } }))}>
                  <Trash2Icon />
                  {t("int.delete")}
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4 grid gap-2">
          <p className="text-sm font-medium">{t("int.api.docs")}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a href="/docs/api" target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm", variant: "outline" })}>
              {t("int.api.docsOpen")}
            </a>
            <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1">{origin}/api/v1/openapi.json</code>
            <CopyButton value={`${origin}/api/v1/openapi.json`} />
          </div>
          <p className="text-xs text-muted-foreground">{t("int.api.docsHint")}</p>
        </div>
        <div className="mt-4 grid gap-1.5">
          <p className="text-sm font-medium">{t("int.api.example")}</p>
          <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">{example}</pre>
        </div>
      </Card>
      <Card title={t("int.api.log")} hint={t("int.api.logHint")} icon={<WebhookIcon className="size-4" />}>
        <ul className="divide-y text-xs">
          {(data.apiLog ?? []).length === 0 && <li className="py-2 text-muted-foreground">{t("int.api.logEmpty")}</li>}
          {(data.apiLog ?? []).map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <Pill tone={l.status < 300 ? "green" : l.status < 500 ? "amber" : "red"}>{l.status}</Pill>
              <code className="font-medium">{l.method}</code>
              <code className="min-w-0 flex-1 truncate">{l.path}</code>
              <span className="text-muted-foreground">
                {l.keyName} · {new Date(l.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

function ImportCard() {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const input = useRef<HTMLInputElement>(null)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    const csv = await file.text()
    await run(async () => {
      const r = await importContactsCsv({ data: { csv } })
      toast.ok(t("int.import.done", { n: r.imported, s: r.skipped }))
    })
    if (input.current) input.current.value = ""
  }

  return (
    <Card title={t("int.import.title")} hint={t("int.import.hint")} icon={<PlugZapIcon className="size-4" />}>
      <input ref={input} type="file" accept=".csv,text/csv" hidden data-testid="csv-file" onChange={(ev) => onFile(ev.target.files?.[0])} />
      <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>
        {t("int.import.choose")}
      </Button>
    </Card>
  )
}

function leadSnippet(origin: string, token: string, t: (k: TKey) => string) {
  return [
    '<form id="flowproodz-lead">',
    `  <input name="firstName" placeholder="${t("lead.firstName")}" required>`,
    `  <input name="lastName" placeholder="${t("lead.lastName")}">`,
    `  <input name="email" type="email" placeholder="${t("lead.email")}" required>`,
    `  <input name="phone" placeholder="${t("lead.phone")}">`,
    '  <input name="hp" style="display:none" tabindex="-1" autocomplete="off">',
    `  <button>${t("lead.send")}</button>`,
    "</form>",
    "<script>",
    '(function(){var f=document.getElementById("flowproodz-lead"),q=new URLSearchParams(location.search);',
    'f.addEventListener("submit",function(e){e.preventDefault();var d=Object.fromEntries(new FormData(f));',
    '["utm_source","utm_medium","utm_campaign","gclid","fbclid","ttclid"].forEach(function(k){if(q.get(k))d[k]=q.get(k)});',
    `fetch("${origin}/api/lead/${token}",{method:"POST",body:JSON.stringify(d)})`,
    `.then(function(r){f.innerHTML=r.ok?${JSON.stringify(t("lead.thanks"))}:${JSON.stringify(t("lead.error"))}})})})();`,
    "</script>",
  ].join("\n")
}

/** Paiement en ligne des factures par les clients (Konnect : carte bancaire, e-DINAR, wallet). */
function KonnectCard() {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [cfg, setCfg] = useState<Awaited<ReturnType<typeof getKonnectSettings>> | null>(null)
  const [form, setForm] = useState({ apiKey: "", walletId: "", sandbox: false })
  const [editing, setEditing] = useState(false)
  const load = () =>
    getKonnectSettings().then((c) => {
      setCfg(c)
      setForm({ apiKey: "", walletId: c.walletId, sandbox: c.sandbox })
    })
  useEffect(() => {
    void load()
  }, [])
  if (!cfg) return null
  const showForm = !cfg.connected || editing
  return (
    <Card
      title={t("konnect.title")}
      hint={t("konnect.hint")}
      icon={<CreditCardIcon className="size-4" />}
      status={<Pill tone={cfg.connected ? "green" : "neutral"}>{cfg.connected ? t("int.connected") : t("int.notConnected")}</Pill>}
    >
      {!cfg.owner ? (
        <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
      ) : showForm ? (
        <form
          className="grid gap-3"
          data-testid="konnect-form"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await run(() => saveKonnect({ data: form }), t("konnect.saved"))) {
              setEditing(false)
              await load()
            }
          }}
        >
          <Field label={t("konnect.apiKey")} htmlFor="konnect-key">
            <PasswordInput id="konnect-key" required autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
          </Field>
          <Field label={t("konnect.wallet")} htmlFor="konnect-wallet">
            <Input id="konnect-wallet" required value={form.walletId} onChange={(e) => setForm({ ...form, walletId: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[#FC5F00]" checked={form.sandbox} onChange={(e) => setForm({ ...form, sandbox: e.target.checked })} />
            {t("konnect.sandbox")}
          </label>
          <p className="text-xs text-muted-foreground">{t("konnect.where")}</p>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {t("common.save")}
            </Button>
            {editing && (
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className="grid gap-3" data-testid="konnect-ready">
          <p className="text-sm font-medium">{t("konnect.connectedAs", { wallet: cfg.walletId })}</p>
          {cfg.sandbox && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{t("konnect.sandboxOn")}</p>}
          <p className="text-sm text-muted-foreground">{t("konnect.today")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              {t("konnect.edit")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                if (await run(() => disconnectKonnect(), t("konnect.disconnected"))) await load()
              }}
            >
              {t("konnect.disconnect")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

const GATEWAY_TEXT = {
  flouci: { title: "gw.flouci.title", hint: "gw.flouci.hint", pub: "gw.flouci.pub", secret: "gw.flouci.secret", where: "gw.flouci.where", sandbox: "gw.flouci.sandbox" },
  clictopay: { title: "gw.ctp.title", hint: "gw.ctp.hint", pub: "gw.ctp.pub", secret: "gw.ctp.secret", where: "gw.ctp.where", sandbox: "gw.ctp.sandbox" },
} as const

/** Paiement en ligne des factures par Flouci (wallet et carte) ou ClicToPay (cartes bancaires : Zitouna, BIAT, STB… via la SMT). */
function GatewayCard({ provider }: { provider: "flouci" | "clictopay" }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const tx = GATEWAY_TEXT[provider]
  const [cfg, setCfg] = useState<Awaited<ReturnType<typeof getPaymentGateways>> | null>(null)
  const [form, setForm] = useState({ publicKey: "", secret: "", sandbox: false })
  const [editing, setEditing] = useState(false)
  const load = () =>
    getPaymentGateways().then((c) => {
      setCfg(c)
      setForm({ publicKey: c[provider].publicKey, secret: "", sandbox: c[provider].sandbox })
    })
  useEffect(() => {
    void load()
  }, [])
  if (!cfg) return null
  const cur = cfg[provider]
  const showForm = !cur.connected || editing
  return (
    <Card
      title={t(tx.title)}
      hint={t(tx.hint)}
      icon={<CreditCardIcon className="size-4" />}
      status={<Pill tone={cur.connected ? "green" : "neutral"}>{cur.connected ? t("int.connected") : t("int.notConnected")}</Pill>}
    >
      {!cfg.owner ? (
        <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
      ) : showForm ? (
        <form
          className="grid gap-3"
          data-testid={`gw-form-${provider}`}
          onSubmit={async (e) => {
            e.preventDefault()
            if (await run(() => savePaymentGateway({ data: { provider, ...form } }), t("gw.saved"))) {
              setEditing(false)
              await load()
            }
          }}
        >
          <Field label={t(tx.pub)} htmlFor={`gw-pub-${provider}`}>
            <Input id={`gw-pub-${provider}`} required autoComplete="off" value={form.publicKey} onChange={(e) => setForm({ ...form, publicKey: e.target.value })} />
          </Field>
          <Field label={t(tx.secret)} htmlFor={`gw-secret-${provider}`}>
            <PasswordInput id={`gw-secret-${provider}`} required autoComplete="off" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[#FC5F00]" checked={form.sandbox} onChange={(e) => setForm({ ...form, sandbox: e.target.checked })} />
            {t(tx.sandbox)}
          </label>
          <p className="text-xs text-muted-foreground">{t(tx.where)}</p>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {t("common.save")}
            </Button>
            {editing && (
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className="grid gap-3" data-testid={`gw-ready-${provider}`}>
          <p className="text-sm font-medium">{t("gw.connectedAs", { id: cur.publicKey })}</p>
          {cur.sandbox && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{t("gw.sandboxOn")}</p>}
          <p className="text-sm text-muted-foreground">{t("gw.today")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              {t("gw.edit")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                if (await run(() => disconnectPaymentGateway({ data: { provider } }), t("gw.disconnected"))) await load()
              }}
            >
              {t("gw.disconnect")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

/** Google Agenda : rendez-vous de l'Agent créés avec un vrai lien Google Meet ; créneaux occupés exclus. */
function GoogleCalendarCard() {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [st, setSt] = useState<Awaited<ReturnType<typeof getGoogleCalendarStatus>> | null>(null)
  const back = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("gcal") : null
  const load = () => getGoogleCalendarStatus().then(setSt)
  useEffect(() => {
    void load()
  }, [])
  if (!st) return null
  return (
    <Card
      title={t("gcal.title")}
      hint={t("gcal.hint")}
      icon={<CalendarIcon className="size-4" />}
      status={<Pill tone={st.connected ? "green" : "neutral"}>{st.connected ? t("int.connected") : t("int.notConnected")}</Pill>}
    >
      {back === "connected" && <p className="mb-2 text-sm text-green-700 dark:text-green-400">{t("gcal.back.ok")}</p>}
      {back && back !== "connected" && <p className="mb-2 text-sm text-destructive">{t("gcal.back.error")}</p>}
      {!st.available ? (
        <p className="text-sm text-muted-foreground">{t("gcal.unavailable")}</p>
      ) : !st.owner ? (
        <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
      ) : st.connected ? (
        <div className="grid gap-3" data-testid="gcal-ready">
          <p className="text-sm font-medium">{t("gcal.connectedAs", { email: st.email })}</p>
          <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
            <li>{t("gcal.does1")}</li>
            <li>{t("gcal.does2")}</li>
            <li>{t("gcal.does3")}</li>
          </ul>
          <Button variant="outline" className="w-fit" disabled={busy} onClick={async () => (await run(() => disconnectGoogleCalendar(), t("gcal.disconnected"))) && (await load())}>
            {t("gcal.disconnect")}
          </Button>
        </div>
      ) : (
        <div className="grid gap-3">
          <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
            <li>{t("gcal.does1")}</li>
            <li>{t("gcal.does2")}</li>
            <li>{t("gcal.does3")}</li>
          </ul>
          <a href="/api/integrations/gcal/start" className={`${buttonVariants({ variant: "default" })} w-fit`} data-testid="gcal-connect">
            {t("gcal.connect")}
          </a>
          <p className="text-xs text-muted-foreground">{t("gcal.note")}</p>
        </div>
      )}
    </Card>
  )
}

/** Conversions publicitaires : les ventes gagnées et les prospects qualifiés renvoyés à Meta (API Conversions) et à Google Ads (fichier). */
function ConversionsCard() {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [cfg, setCfg] = useState<Awaited<ReturnType<typeof getConversionSettings>> | null>(null)
  const [meta, setMeta] = useState({ datasetId: "", token: "", testCode: "" })
  const [names, setNames] = useState({ wonName: "Vente CRM", qualifiedName: "Prospect qualifié CRM" })
  const [result, setResult] = useState("")
  const load = () =>
    getConversionSettings().then((c) => {
      setCfg(c)
      setMeta({ datasetId: c.meta.datasetId, token: "", testCode: c.meta.testCode })
      setNames({ wonName: c.google.wonName, qualifiedName: c.google.qualifiedName })
    })
  useEffect(() => {
    void load()
  }, [])
  if (!cfg) return null
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const feed = cfg.google.feedToken ? `${origin}/api/conversions/google/${cfg.google.feedToken}.csv` : ""
  const on = cfg.meta.connected || !!cfg.google.feedToken
  return (
    <div className="grid gap-5">
      <Card title={t("conv.title")} hint={t("conv.hint")} icon={<MegaphoneIcon className="size-4" />} status={<Pill tone={on ? "green" : "neutral"}>{on ? t("int.active") : t("int.notConnected")}</Pill>}>
        <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
          <li>{t("conv.what1")}</li>
          <li>{t("conv.what2")}</li>
          <li>{t("conv.what3")}</li>
        </ul>
        <p className="mt-3 text-sm">{t("conv.stats", { total: cfg.stats.total, meta: cfg.stats.metaSent })}</p>
        {cfg.stats.lastError && <p className="text-xs text-amber-700 dark:text-amber-300">{cfg.stats.lastError}</p>}
        {cfg.owner && on && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                let r: Awaited<ReturnType<typeof sendConversionsNow>> | null = null
                if (
                  await run(async () => {
                    r = await sendConversionsNow()
                  })
                ) {
                  const x = r as Awaited<ReturnType<typeof sendConversionsNow>> | null
                  if (x) setResult(x.error ? x.error : t("conv.sentNow", { found: x.found, sent: x.sent }))
                  await load()
                }
              }}
            >
              {t("conv.sendNow")}
            </Button>
            {result && <span className="text-sm text-muted-foreground">{result}</span>}
          </div>
        )}
      </Card>

      <Card title={t("conv.meta.title")} hint={t("conv.meta.hint")} icon={<SiMeta className="size-4" />} status={<Pill tone={cfg.meta.connected ? "green" : "neutral"}>{cfg.meta.connected ? t("int.connected") : t("int.notConnected")}</Pill>}>
        {!cfg.owner ? (
          <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
        ) : (
          <form
            className="grid gap-3"
            data-testid="conv-meta-form"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await run(() => saveMetaConversions({ data: meta }), t("conv.meta.saved"))) await load()
            }}
          >
            <Field label={t("conv.meta.dataset")} htmlFor="conv-dataset">
              <Input id="conv-dataset" inputMode="numeric" required value={meta.datasetId} onChange={(e) => setMeta({ ...meta, datasetId: e.target.value })} />
            </Field>
            <Field label={cfg.meta.connected ? t("conv.meta.tokenKeep") : t("conv.meta.token")} htmlFor="conv-token">
              <PasswordInput id="conv-token" autoComplete="off" required={!cfg.meta.connected} value={meta.token} onChange={(e) => setMeta({ ...meta, token: e.target.value })} />
            </Field>
            <Field label={t("conv.meta.test")} htmlFor="conv-test">
              <Input id="conv-test" value={meta.testCode} onChange={(e) => setMeta({ ...meta, testCode: e.target.value })} />
            </Field>
            <ol className="grid list-decimal gap-1 pl-5 text-xs text-muted-foreground">
              <li>{t("conv.meta.s1")}</li>
              <li>{t("conv.meta.s2")}</li>
              <li>{t("conv.meta.s3")}</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {t("common.save")}
              </Button>
              {cfg.meta.connected && (
                <Button type="button" variant="outline" disabled={busy} onClick={async () => (await run(() => disconnectMetaConversions(), t("conv.off"))) && (await load())}>
                  {t("conv.disconnect")}
                </Button>
              )}
            </div>
          </form>
        )}
      </Card>

      <Card title={t("conv.google.title")} hint={t("conv.google.hint")} icon={<SiGoogleads className="size-4" />} status={<Pill tone={feed ? "green" : "neutral"}>{feed ? t("int.active") : t("int.notConnected")}</Pill>}>
        {!cfg.owner ? (
          <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
        ) : (
          <div className="grid gap-3" data-testid="conv-google">
            <Field label={t("conv.google.won")} htmlFor="conv-won">
              <Input id="conv-won" value={names.wonName} onChange={(e) => setNames({ ...names, wonName: e.target.value })} />
            </Field>
            <Field label={t("conv.google.qualified")} htmlFor="conv-qualified">
              <Input id="conv-qualified" value={names.qualifiedName} onChange={(e) => setNames({ ...names, qualifiedName: e.target.value })} />
            </Field>
            {feed && (
              <Field label={t("conv.google.url")} htmlFor="conv-url">
                <div className="flex items-center gap-2">
                  <Input id="conv-url" readOnly value={feed} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
                  <CopyButton value={feed} />
                </div>
              </Field>
            )}
            <ol className="grid list-decimal gap-1 pl-5 text-xs text-muted-foreground">
              <li>{t("conv.google.s1")}</li>
              <li>{t("conv.google.s2")}</li>
              <li>{t("conv.google.s3")}</li>
              <li>{t("conv.google.s4")}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t("conv.google.note")}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={async () => (await run(() => enableGoogleConversions({ data: { ...names, regenerate: false } }), t("conv.google.saved"))) && (await load())}>
                {feed ? t("common.save") : t("conv.google.enable")}
              </Button>
              {feed && (
                <>
                  <Button variant="outline" disabled={busy} onClick={async () => (await run(() => enableGoogleConversions({ data: { ...names, regenerate: true } }), t("conv.google.renewed"))) && (await load())}>
                    {t("conv.google.renew")}
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={async () => (await run(() => disableGoogleConversions(), t("conv.off"))) && (await load())}>
                    {t("conv.disconnect")}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}

/** Statistiques Google Ads : un script collé une fois dans Google Ads envoie chaque jour les chiffres des campagnes (sans jeton développeur). */
function GoogleAdsStatsCard() {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [st, setSt] = useState<Awaited<ReturnType<typeof getGoogleAdsStatsSettings>> | null>(null)
  const load = () => getGoogleAdsStatsSettings().then(setSt)
  useEffect(() => {
    void load()
  }, [])
  if (!st) return null
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const script = st.token ? googleAdsScript(`${origin}/api/google-ads-stats/${st.token}`) : ""
  return (
    <Card
      title={t("gstats.title")}
      hint={t("gstats.hint")}
      icon={<SiGoogleads className="size-4" />}
      status={<Pill tone={st.lastPushAt ? "green" : "neutral"}>{st.lastPushAt ? t("int.active") : st.enabled ? t("gstats.waitingPill") : t("int.notConnected")}</Pill>}
    >
      {!st.owner ? (
        <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
      ) : !st.enabled ? (
        <div className="grid gap-3">
          <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
            <li>{t("gstats.what1")}</li>
            <li>{t("gstats.what2")}</li>
            <li>{t("gstats.what3")}</li>
          </ul>
          <Button className="w-fit" disabled={busy} data-testid="gstats-enable" onClick={async () => (await run(() => enableGoogleAdsStats({ data: { regenerate: false } }), t("gstats.enabled"))) && (await load())}>
            {t("gstats.enable")}
          </Button>
        </div>
      ) : (
        <div className="grid gap-3" data-testid="gstats-ready">
          <p className="text-sm">
            {st.lastPushAt ? t("gstats.last", { at: formatDateTime(st.lastPushAt), account: st.account, n: st.campaigns }) : t("gstats.never")}
          </p>
          <Field label={t("gstats.script")} htmlFor="gstats-script">
            <textarea id="gstats-script" readOnly rows={8} value={script} onFocus={(ev) => ev.target.select()} className="w-full rounded-lg border bg-muted p-3 font-mono text-xs" />
          </Field>
          <CopyButton value={script} />
          <ol className="grid list-decimal gap-1.5 pl-5 text-sm">
            <li>{t("gstats.s1")}</li>
            <li>{t("gstats.s2")}</li>
            <li>{t("gstats.s3")}</li>
            <li>{t("gstats.s4")}</li>
          </ol>
          <p className="text-xs text-muted-foreground">{t("gstats.note")}</p>
          <div className="flex flex-wrap gap-2">
            {st.lastPushAt && (
              <Link to="/ads" search={{ source: "google" }} className={`${buttonVariants({ variant: "outline" })} w-fit`} data-testid="gstats-open">
                {t("ads.open")}
              </Link>
            )}
            <Button variant="outline" disabled={busy} onClick={async () => (await run(() => enableGoogleAdsStats({ data: { regenerate: true } }), t("gstats.renewed"))) && (await load())}>
              {t("gstats.renew")}
            </Button>
            <Button variant="outline" disabled={busy} onClick={async () => (await run(() => disableGoogleAdsStats(), t("gstats.disabled"))) && (await load())}>
              {t("gstats.disable")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}

/** Prospects des formulaires publicitaires Google Ads : adresse et clé à coller dans Google Ads. */
function GoogleAdsCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const url = data.leadToken ? `${origin}/api/google-ads/${data.leadToken}` : ""
  return (
    <Card
      title={t("gads.title")}
      hint={t("gads.hint")}
      icon={<MegaphoneIcon className="size-4" />}
      status={<Pill tone={data.leadToken ? "green" : "neutral"}>{data.leadToken ? t("int.active") : t("int.notConnected")}</Pill>}
    >
      <p className="mb-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">{t("mkt.lead.shared")}</p>
      {data.leadToken ? (
        <div className="grid gap-3" data-testid="gads-ready">
          <Field label={t("gads.url")} htmlFor="gads-url">
            <div className="flex items-center gap-2">
              <Input id="gads-url" readOnly value={url} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
              <CopyButton value={url} />
            </div>
          </Field>
          <Field label={t("gads.key")} htmlFor="gads-key">
            <div className="flex items-center gap-2">
              <Input id="gads-key" readOnly value={data.leadToken} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
              <CopyButton value={data.leadToken} />
            </div>
          </Field>
          <ol className="grid list-decimal gap-1.5 pl-5 text-sm">
            <li>{t("gads.s1")}</li>
            <li>{t("gads.s2")}</li>
            <li>{t("gads.s3")}</li>
            <li>{t("gads.s4")}</li>
          </ol>
          <p className="text-xs text-muted-foreground">{t("gads.note")}</p>
        </div>
      ) : (
        <div className="grid gap-2">
          <p className="text-sm text-muted-foreground">{t("gads.enableHint")}</p>
          <Button className="w-fit" disabled={!data.owner || busy} onClick={() => run(() => enableLeadForm(), t("mkt.lead.enabled"))}>
            {t("gads.enable")}
          </Button>
        </div>
      )}
    </Card>
  )
}

function LeadFormCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const snippet = data.leadToken ? leadSnippet(origin, data.leadToken, t) : ""
  return (
    <Card
      title={t("mkt.lead.title")}
      hint={t("mkt.lead.hint")}
      icon={<MegaphoneIcon className="size-4" />}
      status={<Pill tone={data.leadToken ? "green" : "neutral"}>{data.leadToken ? t("int.active") : t("int.notConnected")}</Pill>}
    >
      <p className="mb-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">{t("mkt.lead.shared")}</p>
      {data.leadToken ? (
        <div className="grid gap-3">
          <Field label={t("mkt.lead.snippet")} htmlFor="lead-snippet">
            <textarea id="lead-snippet" readOnly rows={9} value={snippet} onFocus={(ev) => ev.target.select()} className="w-full rounded-lg border bg-muted p-3 font-mono text-xs" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <CopyButton value={snippet} />
            {data.owner && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => run(() => enableLeadForm(), t("mkt.lead.enabled"))}>
                  {t("mkt.lead.regenerate")}
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => run(() => disableLeadForm(), t("mkt.lead.disabled"))}>
                  {t("mkt.lead.disable")}
                </Button>
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t("mkt.lead.warn")}</p>
        </div>
      ) : (
        <Button disabled={!data.owner || busy} onClick={() => run(() => enableLeadForm(), t("mkt.lead.enabled"))}>
          {t("mkt.lead.enable")}
        </Button>
      )}
    </Card>
  )
}

function MarketingInfoCard() {
  const { t } = useI18n()
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={t("mkt.ads.title")} hint={t("mkt.ads.hint")} icon={<MegaphoneIcon className="size-4" />}>
        <ul className="grid gap-2 text-sm break-words text-muted-foreground">
          <li>{t("mkt.ads.google")}</li>
          <li>{t("mkt.ads.meta")}</li>
          <li>{t("mkt.ads.tiktok")}</li>
        </ul>
      </Card>
      <Card title={t("mkt.wa.title")} hint={t("mkt.wa.hint")} icon={<PlugZapIcon className="size-4" />}>
        <p className="text-sm text-muted-foreground">{t("mkt.wa.where")}</p>
        <h3 className="mt-4 text-sm font-medium">{t("mkt.social.title")}</h3>
        <p className="text-sm text-muted-foreground">{t("mkt.social.hint")}</p>
      </Card>
    </div>
  )
}

/** Importe les prospects des formulaires publicitaires (Lead Ads) de la Page connectée ; l'import a aussi lieu chaque matin. */
function MetaLeadsImport() {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [result, setResult] = useState<{ imported: number; existing: number; forms: number } | null>(null)
  return (
    <div className="grid gap-2 rounded-lg border bg-muted/30 p-3">
      <p className="text-sm font-medium">{t("int.metaLeads.title")}</p>
      <p className="text-xs text-muted-foreground">{t("int.metaLeads.hint")}</p>
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setResult(await importMetaLeads())
          })
        }
      >
        <DownloadIcon /> {busy ? t("int.metaLeads.running") : t("int.metaLeads.cta")}
      </Button>
      {result && <p role="status" className="text-sm">{t("int.metaLeads.result", { imported: result.imported, existing: result.existing, forms: result.forms })}</p>}
    </div>
  )
}

/** Pack IA : branche un agent Oryxos sur ce CRM (clé, serveur MCP, alerte « message reçu »). */
function AgentCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [hook, setHook] = useState("")
  const [made, setMade] = useState<{ key: string; mcpUrl: string; webhookSecret: string | null } | null>(null)
  if (data.plan !== "ia") {
    return (
      <Card title="Agent IA (Oryxos)" hint={t("int.agent.hint")} icon={<LockIcon className="size-4" />} status={<Pill tone="neutral">{t("int.agent.locked")}</Pill>}>
        <p className="text-sm text-muted-foreground">{t("int.agent.upgrade")}</p>
      </Card>
    )
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    await run(async () => {
      setMade(await connectAgent({ data: { name: "Agent Oryxos", webhookUrl: hook.trim() || undefined } }))
    }, t("int.agent.done"))
  }
  return (
    <Card title="Agent IA (Oryxos)" hint={t("int.agent.hint")} icon={<BotIcon className="size-4" />} status={<Pill tone="blue">{t("int.agent.plan")}</Pill>}>
      {!data.owner ? (
        <p className="text-sm text-muted-foreground">{t("int.ownerOnly")}</p>
      ) : made ? (
        <div className="grid gap-4 text-sm">
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2">{t("int.agent.once")}</p>
          <Field label={t("int.agent.mcpUrl")} htmlFor="ag-url">
            <div className="flex gap-2">
              <Input id="ag-url" readOnly value={made.mcpUrl} />
              <CopyButton value={made.mcpUrl} />
            </div>
          </Field>
          <Field label={t("int.agent.header")} htmlFor="ag-key">
            <div className="flex gap-2">
              <Input id="ag-key" readOnly value={`Authorization: Bearer ${made.key}`} />
              <CopyButton value={`Authorization: Bearer ${made.key}`} />
            </div>
          </Field>
          {made.webhookSecret && (
            <Field label={t("int.agent.secret")} htmlFor="ag-secret">
              <div className="flex gap-2">
                <Input id="ag-secret" readOnly value={made.webhookSecret} />
                <CopyButton value={made.webhookSecret} />
              </div>
            </Field>
          )}
          <ol className="grid list-decimal gap-1 pl-5 text-muted-foreground">
            <li>{t("int.agent.step1")}</li>
            <li>{t("int.agent.step2")}</li>
            <li>{t("int.agent.step3")}</li>
          </ol>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <p className="text-sm text-muted-foreground">{t("int.agent.what")}</p>
          <Field label={t("int.agent.hookUrl")} htmlFor="ag-hook">
            <Input id="ag-hook" type="url" placeholder="https://…/hooks/…" value={hook} onChange={(e) => setHook(e.target.value)} />
          </Field>
          <p className="text-xs text-muted-foreground">{t("int.agent.hookHint")}</p>
          <Button type="submit" className="w-fit" disabled={busy}>
            <BotIcon /> {t("int.agent.cta")}
          </Button>
        </form>
      )}
    </Card>
  )
}

function KapsoWhatsappCard({ data }: { data: Data }) {
  const { run, busy } = useAction()
  const connected = data.kapso?.status === "connected"
  const pending = data.kapso?.status === "pending"
  return (
    <Card
      title="WhatsApp Business"
      hint="Connectez votre numéro WhatsApp Business en 1 clic pour recevoir les messages dans l'Inbox et activer votre Agent commercial."
      icon={<SiWhatsapp className="size-4" />}
      status={connected ? <Pill tone="green">Connecté</Pill> : pending ? <Pill tone="amber">En attente</Pill> : undefined}
    >
      {!data.owner ? (
        <p className="text-sm text-muted-foreground">Seul le propriétaire de l'espace peut connecter ou déconnecter WhatsApp.</p>
      ) : connected ? (
        <div className="grid gap-4 text-sm">
          <p className="font-medium">Numéro connecté : {data.kapso?.phoneNumber || data.kapso?.phoneNumberId}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => run(() => disconnectKapso(), "WhatsApp déconnecté")}
            >
              Déconnecter WhatsApp
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 text-sm">
          <p className="text-muted-foreground">
            Vous allez être redirigé vers la fenêtre sécurisée Meta / WhatsApp Business : connectez votre numéro sans jamais partager vos mots de passe avec Flowproodz.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={async () => {
                try {
                  const res = await startKapsoConnect()
                  if (res?.url) window.location.href = res.url
                } catch (e) {
                  toast.error(errorMessage(e))
                }
              }}
            >
              <SiWhatsapp /> Connecter WhatsApp Business
            </Button>
            {pending && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => refreshKapsoStatus(), "État WhatsApp vérifié")}
              >
                Vérifier la connexion
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

function ComposioProviderCard({ data }: { data: Data }) {
  const { lang } = useI18n()
  return (
    <Card
      title="Composio"
      hint={lang === "en" ? "Connect the approved Google and social tools used by your CRM and Agent." : "Connectez les outils Google et sociaux autorisés, utilisés par votre CRM et votre Agent."}
      icon={<PlugZapIcon className="size-4" />}
    >
      {(data.composio?.toolkits ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {lang === "en" ? "No Composio connector is enabled on this server yet." : "Aucun connecteur Composio n'est encore activé sur ce serveur."}
        </p>
      ) : (
        <div className="grid gap-4">
          {(data.composio?.toolkits ?? []).map((item) => <ComposioToolkitCard key={item.id} item={item} owner={data.owner} />)}
        </div>
      )}
    </Card>
  )
}

function composioIcon(toolkit: ComposioToolkit): ReactNode {
  switch (toolkit) {
    case "gmail": return <SiGmail />
    case "outlook": return <MailIcon />
    case "googlecalendar": return <CalendarIcon />
    case "googledocs": return <SiGoogledocs />
    case "googledrive": return <SiGoogledrive />
    case "googlesheets": return <SiGooglesheets />
    case "googlebusinessprofile": return <SiGoogle />
    case "googleanalytics": return <SiGoogleanalytics />
    case "googlesearchconsole": return <SiGooglesearchconsole />
    case "googletagmanager": return <SiGoogletagmanager />
    case "googleads": return <SiGoogleads />
    case "metaads": return <SiMeta />
    case "facebook": return <SiFacebook />
    case "instagram": return <FaInstagram />
    case "linkedin": return <FaLinkedinIn />
  }
}

function ComposioToolkitCard({ item, owner }: { item: Data["composio"]["toolkits"][number]; owner: boolean }) {
  const { lang } = useI18n()
  const { run, busy } = useAction()
  const desc = lang === "en" ? item.descriptionEn : item.descriptionFr
  return (
    <Card
      title={item.label}
      hint={desc}
      icon={<Logo>{composioIcon(item.id)}</Logo>}
      status={item.connected ? <Pill tone="green">{lang === "en" ? "Connected" : "Connecté"}</Pill> : undefined}
    >
      {!owner ? (
        <p className="text-sm text-muted-foreground">
          {lang === "en" ? "Only the workspace owner can manage this connection." : "Seul le propriétaire de l'espace peut gérer cette connexion."}
        </p>
      ) : item.connected ? (
        <div className="grid gap-3 text-sm">
          {item.accountLabel && <p className="font-medium">{item.accountLabel}</p>}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            disabled={busy}
            onClick={() => run(() => disconnectComposio({ data: { toolkit: item.id } }), `${item.label} déconnecté`)}
          >
            {lang === "en" ? `Disconnect ${item.label}` : `Déconnecter ${item.label}`}
          </Button>
        </div>
      ) : (
        <div className="grid gap-3 text-sm">
          <Button
            type="button"
            className="w-fit"
            disabled={busy}
            onClick={async () => {
              try {
                const res = await startComposioConnect({ data: { toolkit: item.id } })
                if (res?.url) window.location.href = res.url
              } catch (e) {
                toast.error(errorMessage(e))
              }
            }}
          >
            <PlugZapIcon /> {lang === "en" ? `Connect ${item.label}` : `Connecter ${item.label}`}
          </Button>
        </div>
      )}
    </Card>
  )
}
