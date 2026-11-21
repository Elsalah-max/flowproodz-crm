import { useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Field } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import { errorMessage } from "@/lib/format"
import { REPLY_MODES } from "@/lib/agent-config"
import type { ReplyMode } from "@/lib/agent-config"
import { saveAgentSettings } from "@/server/agent-chat"

type Settings = { inboxEnabled: boolean; replyMode: string; offHoursOnly: boolean; officeStart: string; officeEnd: string; officeDays: number[]; maxAutoReplies: number; agentName: string | null; ownerWhatsapp: string | null }

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const

/** Réglages de l'Agent : répond-il aux clients, avec quelle autonomie, à quelles heures. */
export function AgentSettingsPanel({ settings, usage, canEdit }: { settings: Settings; usage: { used: number; quota: number }; canEdit: boolean }) {
  const { t } = useI18n()
  const router = useRouter()
  const [f, setF] = useState({ ...settings, agentName: settings.agentName ?? "", ownerWhatsapp: settings.ownerWhatsapp ?? "" })
  const [busy, setBusy] = useState(false)
  const pct = usage.quota ? Math.min(100, Math.round((usage.used / usage.quota) * 100)) : 0
  const save = async () => {
    setBusy(true)
    try {
      await saveAgentSettings({ data: { ...f, replyMode: f.replyMode as ReplyMode, maxAutoReplies: Math.round(Number(f.maxAutoReplies) || 1) } })
      toast.ok(t("agentSet.saved"))
      await router.invalidate()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-4">
      <form
        className="grid gap-5 rounded-xl border bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div>
          <h2 className="font-semibold">{t("agentSet.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("agentSet.hint")}</p>
        </div>
        <fieldset disabled={!canEdit} className="grid min-w-0 gap-5">
          <label className="flex items-start gap-3 rounded-lg border p-3">
            <input type="checkbox" id="as-enabled" className="mt-1 size-4 accent-[#FC5F00]" checked={f.inboxEnabled} onChange={(e) => setF({ ...f, inboxEnabled: e.target.checked })} />
            <span>
              <span className="block text-sm font-medium">{t("agentSet.enabled")}</span>
              <span className="block text-xs text-muted-foreground">{t("agentSet.enabledHint")}</span>
            </span>
          </label>

          <Field label={t("agentSet.name")} htmlFor="as-name">
            <Input id="as-name" maxLength={40} placeholder={t("agentSet.namePlaceholder")} value={f.agentName} onChange={(e) => setF({ ...f, agentName: e.target.value })} />
            <p className="text-xs text-muted-foreground">{t("agentSet.nameHint")}</p>
          </Field>

          <fieldset className="grid gap-2" disabled={!f.inboxEnabled}>
            <legend className="mb-1 text-sm font-medium">{t("agentSet.mode")}</legend>
            {REPLY_MODES.map((m) => (
              <label key={m} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${f.replyMode === m ? "border-primary bg-primary/5" : ""}`}>
                <input type="radio" name="as-mode" className="mt-1 size-4 accent-[#FC5F00]" checked={f.replyMode === m} onChange={() => setF({ ...f, replyMode: m })} data-testid={`as-mode-${m}`} />
                <span>
                  <span className="block text-sm font-medium">{t(`agentSet.mode.${m}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`agentSet.mode.${m}Hint`)}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {f.inboxEnabled && f.replyMode === "auto" && (
            <div className="grid gap-3 rounded-lg border p-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[#FC5F00]" checked={f.offHoursOnly} onChange={(e) => setF({ ...f, offHoursOnly: e.target.checked })} data-testid="as-offhours" />
                {t("agentSet.offHours")}
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("agentSet.officeStart")} htmlFor="as-start">
                  <Input id="as-start" type="time" value={f.officeStart} onChange={(e) => setF({ ...f, officeStart: e.target.value })} />
                </Field>
                <Field label={t("agentSet.officeEnd")} htmlFor="as-end">
                  <Input id="as-end" type="time" value={f.officeEnd} onChange={(e) => setF({ ...f, officeEnd: e.target.value })} />
                </Field>
              </div>
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-1 text-sm">{t("agentSet.officeDays")}</legend>
                {DAYS.map((d) => (
                  <label key={d} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-sm ${f.officeDays.includes(d) ? "border-primary bg-primary/5" : ""}`}>
                    <input
                      type="checkbox"
                      className="size-3.5 accent-[#FC5F00]"
                      checked={f.officeDays.includes(d)}
                      onChange={(e) => setF({ ...f, officeDays: e.target.checked ? [...f.officeDays, d].sort() : f.officeDays.filter((x) => x !== d) })}
                    />
                    {t(`agentSet.day.${d}`)}
                  </label>
                ))}
              </fieldset>
              <p className="text-xs text-muted-foreground">{t("agentSet.autoChannels")}</p>
            </div>
          )}

          <Field label={t("agentSet.maxAuto")} htmlFor="as-max">
            <Input id="as-max" type="number" min={1} max={50} className="w-24" value={f.maxAutoReplies} onChange={(e) => setF({ ...f, maxAutoReplies: Number(e.target.value) })} />
            <p className="text-xs text-muted-foreground">{t("agentSet.maxAutoHint")}</p>
          </Field>

          <Field label={t("agentSet.ownerWhatsapp")} htmlFor="as-owner-wa">
            <Input id="as-owner-wa" placeholder="+216 XX XXX XXX" value={f.ownerWhatsapp} onChange={(e) => setF({ ...f, ownerWhatsapp: e.target.value })} />
            <p className="text-xs text-muted-foreground">{t("agentSet.ownerWhatsappHint")}</p>
          </Field>
        </fieldset>
        {canEdit ? (
          <Button type="submit" className="w-fit" disabled={busy} data-testid="as-save">
            {t("common.save")}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">{t("agentSet.ownerOnly")}</p>
        )}
      </form>

      <section className="grid gap-2 rounded-xl border bg-card p-5" data-testid="agent-usage">
        <h2 className="font-semibold">{t("agentSet.usage")}</h2>
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={usage.quota} aria-valuenow={usage.used} aria-label={t("agentSet.usage")}>
            <div className={`h-full rounded-full ${pct >= 80 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="shrink-0 text-sm tabular-nums">{t("agentSet.usageCount", { used: usage.used, quota: usage.quota })}</span>
        </div>
        <p className="text-xs text-muted-foreground">{t("agentSet.usageHint")}</p>
      </section>
    </div>
  )
}
