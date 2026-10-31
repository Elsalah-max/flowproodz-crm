import { useRef, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import { CalendarIcon, CheckIcon, CopyIcon, KeyRoundIcon, MailIcon, MegaphoneIcon, PlugZapIcon, SearchIcon, Trash2Icon, WebhookIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { FaInstagram, FaLinkedinIn, FaMicrosoft } from "react-icons/fa6"
import { SiFacebook, SiGoogle, SiGoogleads, SiGoogleanalytics, SiGooglecalendar, SiMake, SiN8N, SiStripe, SiTiktok, SiWhatsapp, SiZapier } from "react-icons/si"
import { Field, PageHeader, Pill, useAction } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage } from "@/lib/format"
import {
  createApiKey,
  createWebhook,
  deleteApiKey,
  deleteWebhook,
  disableCalendar,
  disableLeadForm,
  enableCalendar,
  enableLeadForm,
  importContactsCsv,
  removeEmailSettings,
  saveEmailSettings,
  sendTestEmail,
  testWebhook,
  toggleWebhook,
} from "@/server/integrations"
import type { getIntegrations } from "@/server/integrations"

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

type PanelId = "email" | "calendar" | "webhooks" | "api" | "import" | "leads" | "whatsapp" | "analytics" | "googlelogin" | "social"

type CatalogItem = {
  id: string
  name: string
  desc: TKey
  icon: ReactNode
  color: string
  kind: "connect" | "included" | "soon"
  connected?: boolean
  panel?: PanelId
}

const Logo = ({ children }: { children: ReactNode }) => <span className="text-white [&_svg]:size-5">{children}</span>

function buildCatalog(data: Data): { title: TKey; items: CatalogItem[] }[] {
  return [
    {
      title: "cat.group.communication",
      items: [
        { id: "email", name: "E-mail (SMTP)", desc: "cat.desc.email", icon: <Logo><MailIcon /></Logo>, color: "bg-[#17212B]", kind: "connect", connected: !!data.email, panel: "email" },
        { id: "whatsapp", name: "WhatsApp", desc: "cat.desc.whatsapp", icon: <Logo><SiWhatsapp /></Logo>, color: "bg-[#25D366]", kind: "included", panel: "whatsapp" },
        { id: "outlook", name: "Outlook / Gmail", desc: "cat.desc.inboxSync", icon: <Logo><FaMicrosoft /></Logo>, color: "bg-[#0078D4]", kind: "soon" },
        { id: "wabusiness", name: "WhatsApp Business API", desc: "cat.desc.waApi", icon: <Logo><SiWhatsapp /></Logo>, color: "bg-[#128C7E]", kind: "soon" },
      ],
    },
    {
      title: "cat.group.calendar",
      items: [{ id: "calendar", name: "Calendrier (ICS)", desc: "cat.desc.calendar", icon: <Logo><SiGooglecalendar /></Logo>, color: "bg-[#4285F4]", kind: "connect", connected: !!data.calendarToken, panel: "calendar" }],
    },
    {
      title: "cat.group.marketing",
      items: [
        { id: "gads", name: "Google Ads", desc: "cat.desc.gads", icon: <Logo><SiGoogleads /></Logo>, color: "bg-[#4285F4]", kind: "connect", connected: !!data.leadToken, panel: "leads" },
        { id: "meta", name: "Facebook / Instagram", desc: "cat.desc.meta", icon: <Logo><SiFacebook /></Logo>, color: "bg-[#1877F2]", kind: "connect", connected: !!data.leadToken, panel: "leads" },
        { id: "tiktok", name: "TikTok", desc: "cat.desc.tiktok", icon: <Logo><SiTiktok /></Logo>, color: "bg-black", kind: "connect", connected: !!data.leadToken, panel: "leads" },
        { id: "linkedin", name: "LinkedIn", desc: "cat.desc.linkedin", icon: <Logo><FaLinkedinIn /></Logo>, color: "bg-[#0A66C2]", kind: "connect", connected: !!data.leadToken, panel: "leads" },
        { id: "ga", name: "Google Analytics", desc: "cat.desc.ga", icon: <Logo><SiGoogleanalytics /></Logo>, color: "bg-[#E37400]", kind: "included", panel: "analytics" },
        { id: "social", name: "Réseaux sociaux", desc: "cat.desc.social", icon: <Logo><FaInstagram /></Logo>, color: "bg-[#E4405F]", kind: "included", panel: "social" },
      ],
    },
    {
      title: "cat.group.automation",
      items: [
        { id: "webhooks", name: "Webhooks", desc: "cat.desc.webhooks", icon: <Logo><WebhookIcon /></Logo>, color: "bg-[#17212B]", kind: "connect", connected: data.webhooks.length > 0, panel: "webhooks" },
        { id: "zapier", name: "Zapier", desc: "cat.desc.zapier", icon: <Logo><SiZapier /></Logo>, color: "bg-[#FF4A00]", kind: "connect", connected: data.webhooks.length > 0, panel: "webhooks" },
        { id: "make", name: "Make", desc: "cat.desc.make", icon: <Logo><SiMake /></Logo>, color: "bg-[#6D00CC]", kind: "connect", connected: data.webhooks.length > 0, panel: "webhooks" },
        { id: "n8n", name: "n8n", desc: "cat.desc.n8n", icon: <Logo><SiN8N /></Logo>, color: "bg-[#EA4B71]", kind: "connect", connected: data.webhooks.length > 0, panel: "webhooks" },
      ],
    },
    {
      title: "cat.group.payments",
      items: [
        { id: "konnect", name: "Konnect", desc: "cat.desc.konnect", icon: <Logo><span className="text-lg font-bold">K</span></Logo>, color: "bg-[#0E7C66]", kind: "soon" },
        { id: "flouci", name: "Flouci", desc: "cat.desc.flouci", icon: <Logo><span className="text-lg font-bold">F</span></Logo>, color: "bg-[#00A650]", kind: "soon" },
        { id: "stripe", name: "Stripe", desc: "cat.desc.stripe", icon: <Logo><SiStripe /></Logo>, color: "bg-[#635BFF]", kind: "soon" },
      ],
    },
    {
      title: "cat.group.developers",
      items: [
        { id: "api", name: "API & clés", desc: "cat.desc.api", icon: <Logo><KeyRoundIcon /></Logo>, color: "bg-[#17212B]", kind: "connect", connected: data.apiKeys.length > 0, panel: "api" },
        { id: "csv", name: "Import CSV", desc: "cat.desc.csv", icon: <Logo><PlugZapIcon /></Logo>, color: "bg-[#6B7B86]", kind: "included", panel: "import" },
        { id: "googlelogin", name: "Connexion Google", desc: "cat.desc.googleLogin", icon: <Logo><SiGoogle /></Logo>, color: "bg-[#EA4335]", kind: "connect", connected: data.googleLogin, panel: "googlelogin" },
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

function PanelContent({ id, data }: { id: PanelId; data: Data }) {
  const { t } = useI18n()
  switch (id) {
    case "email":
      return <EmailCard data={data} />
    case "calendar":
      return <CalendarCard data={data} />
    case "webhooks":
      return <WebhooksCard data={data} />
    case "api":
      return <ApiCard data={data} />
    case "import":
      return <ImportCard />
    case "leads":
      return (
        <div className="grid gap-5">
          <LeadFormCard data={data} />
          <MarketingInfoCard />
        </div>
      )
    case "whatsapp":
      return <InfoPanel title={t("mkt.wa.title")} lines={[t("mkt.wa.hint"), t("mkt.wa.where")]} />
    case "social":
      return <InfoPanel title={t("mkt.social.title")} lines={[t("mkt.social.hint")]} />
    case "analytics":
      return <InfoPanel title="Google Analytics" lines={[t("cat.info.ga1"), t("cat.info.ga2")]} />
    case "googlelogin":
      return <InfoPanel title={t("cat.info.gl.title")} lines={[data.googleLogin ? t("cat.info.gl.on") : t("cat.info.gl.off"), t("cat.info.gl.steps")]} />
  }
}

export function Integrations({ data }: { data: Data }) {
  const { t } = useI18n()
  const [q, setQ] = useState("")
  const [open, setOpen] = useState<CatalogItem | null>(null)
  const groups = buildCatalog(data)
    .map((g) => ({ ...g, items: g.items.filter((i) => !q.trim() || `${i.name} ${t(i.desc)}`.toLowerCase().includes(q.trim().toLowerCase())) }))
    .filter((g) => g.items.length > 0)

  return (
    <div className="grid gap-6 p-4 lg:p-6">
      <PageHeader title={t("int.title")} description={t("int.subtitle")} />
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
          {open?.panel && <PanelContent id={open.panel} data={data} />}
        </DialogContent>
      </Dialog>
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

function CalendarCard({ data }: { data: Data }) {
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
          {data.webhooks.length === 0 && <p className="text-sm text-muted-foreground">{t("int.wh.empty")}</p>}
          {data.webhooks.map((h) => (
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
        {data.deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("int.wh.noDeliveries")}</p>
        ) : (
          <ul className="divide-y text-sm">
            {data.deliveries.map((d) => (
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
  const [fresh, setFresh] = useState<string | null>(null)
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const dis = !data.owner || busy

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    return run(async () => {
      const res = await createApiKey({ data: { name } })
      setFresh(res.key)
      setName("")
    }, t("int.api.created"))
  }

  const example = `curl -X POST ${origin}/api/v1/contacts \\\n  -H "Authorization: Bearer ${fresh ?? "fp_..."}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"firstName":"Amine","lastName":"Ben Salah","email":"amine@example.com"}'`

  return (
    <Card title={t("int.api.title")} hint={t("int.api.hint")} icon={<KeyRoundIcon className="size-4" />}>
      {data.owner && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <Field label={t("int.api.name")} htmlFor="api-name" className="min-w-64 flex-1">
            <Input id="api-name" value={name} onChange={(ev) => setName(ev.target.value)} required disabled={dis} />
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
        {data.apiKeys.length === 0 && <li className="py-2 text-muted-foreground">{t("int.api.empty")}</li>}
        {data.apiKeys.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div>
              <p className="font-medium">{k.name}</p>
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
      <div className="mt-4 grid gap-1.5">
        <p className="text-sm font-medium">{t("int.api.example")}</p>
        <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">{example}</pre>
      </div>
    </Card>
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

function leadSnippet(origin: string, token: string) {
  return [
    '<form id="flowproodz-lead">',
    '  <input name="firstName" placeholder="Prénom" required>',
    '  <input name="lastName" placeholder="Nom">',
    '  <input name="email" type="email" placeholder="E-mail" required>',
    '  <input name="phone" placeholder="Téléphone">',
    '  <input name="hp" style="display:none" tabindex="-1" autocomplete="off">',
    "  <button>Envoyer</button>",
    "</form>",
    "<script>",
    '(function(){var f=document.getElementById("flowproodz-lead"),q=new URLSearchParams(location.search);',
    'f.addEventListener("submit",function(e){e.preventDefault();var d=Object.fromEntries(new FormData(f));',
    '["utm_source","utm_medium","utm_campaign","gclid","fbclid","ttclid"].forEach(function(k){if(q.get(k))d[k]=q.get(k)});',
    `fetch("${origin}/api/lead/${token}",{method:"POST",body:JSON.stringify(d)})`,
    '.then(function(r){f.innerHTML=r.ok?"Merci !":"Erreur, réessayez."})})})();',
    "</script>",
  ].join("\n")
}

function LeadFormCard({ data }: { data: Data }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const origin = typeof window !== "undefined" ? window.location.origin : ""
  const snippet = data.leadToken ? leadSnippet(origin, data.leadToken) : ""
  return (
    <Card
      title={t("mkt.lead.title")}
      hint={t("mkt.lead.hint")}
      icon={<MegaphoneIcon className="size-4" />}
      status={<Pill tone={data.leadToken ? "green" : "neutral"}>{data.leadToken ? t("int.active") : t("int.notConnected")}</Pill>}
    >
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
