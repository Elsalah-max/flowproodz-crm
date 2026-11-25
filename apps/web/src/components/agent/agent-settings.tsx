import { useEffect, useState } from "react"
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
import { getAgentAudit, startAgentAudit } from "@/server/audit-fns"
import type { AuditState } from "@/server/agent-audit"
import { AuditCard } from "./audit-card"

type Settings = { inboxEnabled: boolean; replyMode: string; offHoursOnly: boolean; officeStart: string; officeEnd: string; officeDays: number[]; maxAutoReplies: number; agentName: string | null; ownerWhatsapp: string | null }


/** Réglages de l'Agent : répond-il aux clients, avec quelle autonomie, à quelles heures. */
export function AgentSettingsPanel({ settings, usage, canEdit }: { settings: Settings; usage: { used: number; quota: number }; canEdit: boolean }) {
  const { t } = useI18n()
  const router = useRouter()
  const [f, setF] = useState({ ...settings, agentName: settings.agentName ?? "", ownerWhatsapp: settings.ownerWhatsapp ?? "" })
  const [busy, setBusy] = useState(false)
  // Audit de fiabilité : état lu au chargement, puis toutes les 3 secondes tant qu'un audit tourne.
  const [audit, setAudit] = useState<AuditState | null>(null)
  const [auditBusy, setAuditBusy] = useState(false)
  const [ack, setAck] = useState(false)
  const loadAudit = async () => {
    try {
      const r = await getAgentAudit()
      setAudit(r.access ? r.state : null)
    } catch {
      /* l'audit est facultatif : l'écran reste utilisable */
    }
  }
  useEffect(() => {
    void loadAudit()
  }, [])
  const auditRunning = audit?.latest?.status === "running"
  useEffect(() => {
    if (!auditRunning) return
    const id = setInterval(() => void loadAudit(), 3000)
    return () => clearInterval(id)
  }, [auditRunning])
  const runAudit = async () => {
    setAuditBusy(true)
    try {
      await startAgentAudit()
      await loadAudit()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setAuditBusy(false)
    }
  }
  const needsAck = f.inboxEnabled && f.replyMode === "auto" && settings.replyMode !== "auto" && !audit?.allowsAuto
  const pct = usage.quota ? Math.min(100, Math.round((usage.used / usage.quota) * 100)) : 0
  const save = async () => {
    setBusy(true)
    try {
      await saveAgentSettings({ data: { ...f, replyMode: f.replyMode as ReplyMode, offHoursOnly: false, maxAutoReplies: Math.round(Number(f.maxAutoReplies) || 8), acknowledgeRisk: needsAck ? ack : undefined } })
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
      <AuditCard state={audit} canRun={canEdit} busy={auditBusy} onRun={() => void runAudit()} />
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

          {needsAck && (
            <label className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="as-ack">
              <input type="checkbox" className="mt-1 size-4 accent-[#FC5F00]" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              <span>{t("agaudit.ack")}</span>
            </label>
          )}
          <p className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm" data-testid="as-always">{t("agentSet.always")}</p>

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
