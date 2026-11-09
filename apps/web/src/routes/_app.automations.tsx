import { useState } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { BellRingIcon, HandshakeIcon, MailCheckIcon, MessageCircleIcon, ReceiptTextIcon, SendIcon, SparklesIcon, UserPlusIcon } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Switch } from "@workspace/ui/components/switch"
import { Textarea } from "@workspace/ui/components/textarea"
import { Field, PageHeader, Pill, useAction } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { DEFAULT_TEMPLATES, LEAD_KINDS, VARIABLES } from "@/lib/automations"
import type { AutomationKind } from "@/lib/automations"
import { errorMessage, formatDateTime } from "@/lib/format"
import { getAutomations, saveAutomation, sendTestAutomation } from "@/server/automations"
import type { AutomationSetting } from "@/server/automations"

export const Route = createFileRoute("/_app/automations")({
  loader: () => getAutomations(),
  component: AutomationsPage,
})

const ICONS: Record<AutomationKind, LucideIcon> = {
  lead_welcome: UserPlusIcon,
  lead_followup: BellRingIcon,
  message_autoreply: MailCheckIcon,
  deal_won: HandshakeIcon,
}

function AutomationsPage() {
  const data = Route.useLoaderData()
  const { t, lang } = useI18n()
  return (
    <div className="grid max-w-4xl gap-5">
      <PageHeader title={t("auto.title")} description={t("auto.subtitle")} />

      {data.emailFrom ? (
        <p className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm" data-testid="auto-from">
          <SendIcon className="size-4 shrink-0 text-primary" />
          {t("auto.from", { email: data.emailFrom })}
        </p>
      ) : (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300" data-testid="auto-nomail">
          {t("auto.noMail")}{" "}
          <Link to="/integrations" className="font-medium underline">
            {t("auto.noMailLink")}
          </Link>
        </p>
      )}
      {!data.canEdit && <p className="text-sm text-muted-foreground">{t("auto.ownerOnly")}</p>}

      <div className="grid gap-3">
        {data.settings.map((s) => (
          // La clé change avec la langue : un modèle jamais enregistré s'affiche dans la langue de l'interface.
          <AutomationCard key={`${s.kind}-${s.saved ? "saved" : lang}`} setting={s} canEdit={data.canEdit} hasMail={!!data.emailFrom} />
        ))}

        <section className="flex flex-wrap items-start gap-3 rounded-xl border bg-card p-4" data-testid="auto-invoices">
          <ReceiptTextIcon className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-medium">{t("auto.inv.title")}</h2>
              <Pill tone={data.invoiceReminders.enabled ? "green" : "neutral"}>{data.invoiceReminders.enabled ? t("auto.on") : t("auto.off")}</Pill>
            </div>
            <p className="text-sm text-muted-foreground">
              {data.invoiceReminders.enabled ? t("auto.inv.on", { n: data.invoiceReminders.every, max: data.invoiceReminders.max }) : t("auto.inv.off")}
            </p>
          </div>
          <Button variant="outline" size="sm" nativeButton={false} render={<Link to="/billing/settings" hash="bs-remind-title" />}>
            {t("auto.inv.open")}
          </Button>
        </section>

        <section className="flex items-start gap-3 rounded-xl border border-dashed bg-card p-4" data-testid="auto-whatsapp">
          <MessageCircleIcon className="mt-0.5 size-5 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-medium">{t("auto.wa.title")}</h2>
              <Pill tone="violet">{t("auto.soon")}</Pill>
            </div>
            <p className="text-sm text-muted-foreground">{t("auto.wa.hint")}</p>
          </div>
        </section>
      </div>

      <History log={data.log} />
    </div>
  )
}

function AutomationCard({ setting, canEdit, hasMail }: { setting: AutomationSetting; canEdit: boolean; hasMail: boolean }) {
  const { t, lang } = useI18n()
  const { run, busy } = useAction()
  const def = DEFAULT_TEMPLATES[lang][setting.kind]
  const initial = setting.saved ? setting : { ...setting, subject: def.subject, body: def.body }
  const [f, setF] = useState({ ...initial, delayDays: String(initial.delayDays) })
  const [open, setOpen] = useState(false)
  const [testing, setTesting] = useState(false)
  const Icon = ICONS[setting.kind]
  const k = setting.kind
  const isLead = LEAD_KINDS.includes(k)

  const payload = (enabled: boolean) => ({
    kind: k,
    enabled,
    subject: f.subject,
    body: f.body,
    delayDays: Math.min(60, Math.max(1, Math.round(Number(f.delayDays) || 3))),
    includeManual: f.includeManual,
  })

  const toggle = (enabled: boolean) => {
    setF((x) => ({ ...x, enabled }))
    void run(() => saveAutomation({ data: payload(enabled) }), enabled ? t("auto.toast.on") : t("auto.toast.off")).then((ok) => {
      if (!ok) setF((x) => ({ ...x, enabled: !enabled }))
    })
  }

  const sendTest = async () => {
    setTesting(true)
    try {
      const r = await sendTestAutomation({ data: { subject: f.subject, body: f.body } })
      toast.ok(t("auto.toast.test", { email: r.to }))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setTesting(false)
    }
  }

  const when = k === "lead_followup" ? t("auto.k.lead_followup.when", { n: payload(f.enabled).delayDays }) : t(`auto.k.${k}.when` as TKey)

  return (
    <section className="rounded-xl border bg-card p-4" data-testid={`auto-${k}`} aria-labelledby={`auto-${k}-title`}>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`auto-${k}-title`} className="font-medium">
              {t(`auto.k.${k}.title` as TKey)}
            </h2>
            <Pill tone={f.enabled ? "green" : "neutral"}>{f.enabled ? t("auto.on") : t("auto.off")}</Pill>
          </div>
          <p className="text-sm text-muted-foreground">{when}</p>
        </div>
        <Switch
          checked={f.enabled}
          disabled={!canEdit || busy}
          onCheckedChange={(v) => toggle(v)}
          aria-label={t("auto.toggle", { name: t(`auto.k.${k}.title` as TKey) })}
          data-testid={`auto-${k}-switch`}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2 pl-8">
        <Button variant="outline" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid={`auto-${k}-edit`}>
          {open ? t("auto.close") : t("auto.edit")}
        </Button>
      </div>

      {open && (
        <form
          className="mt-4 grid gap-4 border-t pt-4 sm:pl-8"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => saveAutomation({ data: payload(f.enabled) }), t("auto.toast.saved"))
          }}
        >
          <Field label={t("auto.f.subject")} htmlFor={`a-${k}-subject`}>
            <Input id={`a-${k}-subject`} value={f.subject} disabled={!canEdit} onChange={(e) => setF((x) => ({ ...x, subject: e.target.value }))} maxLength={200} />
          </Field>
          <Field label={t("auto.f.body")} htmlFor={`a-${k}-body`}>
            <Textarea id={`a-${k}-body`} rows={8} value={f.body} disabled={!canEdit} onChange={(e) => setF((x) => ({ ...x, body: e.target.value }))} maxLength={5000} />
            <p className="text-xs text-muted-foreground">
              {t("auto.vars")}{" "}
              {VARIABLES.map((v) => (
                <code key={v} className="mr-1 rounded bg-muted px-1 py-0.5">{`{${v}}`}</code>
              ))}
            </p>
          </Field>
          {k === "lead_followup" && (
            <Field label={t("auto.f.delay")} htmlFor={`a-${k}-delay`}>
              <Input
                id={`a-${k}-delay`}
                type="number"
                min={1}
                max={60}
                className="w-28"
                disabled={!canEdit}
                value={f.delayDays}
                onChange={(e) => setF((x) => ({ ...x, delayDays: e.target.value }))}
              />
            </Field>
          )}
          {isLead && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={f.includeManual}
                disabled={!canEdit}
                onChange={(e) => setF((x) => ({ ...x, includeManual: e.target.checked }))}
              />
              <span>
                {t("auto.f.manual")}
                <span className="block text-xs text-muted-foreground">{t("auto.f.manualHint")}</span>
              </span>
            </label>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {t("common.save")}
              </Button>
              <Button type="button" variant="outline" disabled={!hasMail || testing} onClick={() => void sendTest()} data-testid={`auto-${k}-test`}>
                {testing ? t("kit.busy") : t("auto.test")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setF((x) => ({ ...x, subject: def.subject, body: def.body }))}>
                {t("auto.reset")}
              </Button>
            </div>
          )}
        </form>
      )}
    </section>
  )
}

type LogRow = Awaited<ReturnType<typeof getAutomations>>["log"][number]

function History({ log }: { log: LogRow[] }) {
  const { t } = useI18n()
  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="auto-history-title" data-testid="auto-history">
      <h2 id="auto-history-title" className="flex items-center gap-2 font-medium">
        <SparklesIcon className="size-4 text-primary" /> {t("auto.history")}
      </h2>
      {log.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t("auto.history.empty")}</p>
      ) : (
        <ul className="mt-3 divide-y">
          {log.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" data-testid="auto-log">
              <span className="w-36 shrink-0 text-xs text-muted-foreground">{formatDateTime(l.createdAt)}</span>
              <span className="font-medium">{t(`auto.k.${l.kind}.title` as TKey)}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {l.contactId && l.contactName ? (
                  <Link to="/contacts/$contactId" params={{ contactId: l.contactId }} className="hover:underline">
                    {l.contactName}
                  </Link>
                ) : null}{" "}
                {l.sentTo ? `· ${l.sentTo}` : ""}
              </span>
              <span title={l.error ?? undefined}>
                <Pill tone={l.status === "sent" ? "green" : l.status === "failed" ? "red" : "neutral"}>{t(`auto.st.${l.status}` as TKey)}</Pill>
              </span>
              {l.status === "failed" && l.error && <span className="basis-full text-xs text-red-700 dark:text-red-300">{l.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
