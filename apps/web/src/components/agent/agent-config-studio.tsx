import { useEffect, useState } from "react"
import { CheckIcon, ClockIcon, FlaskConicalIcon, HistoryIcon, ListChecksIcon, MessagesSquareIcon, ScrollTextIcon, SendIcon, Trash2Icon } from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import { errorMessage, formatDate } from "@/lib/format"
import { CONFIG_GROUPS, GROUP_LABELS } from "@/lib/agent-config-fields"
import { FIELD_STATUS_LABELS, buildRecap } from "@/lib/agent-config-core"
import type { ConfigState, FieldStatus, StatusMap, RecapSection } from "@/lib/agent-config-core"
import type { TKey } from "@/i18n"
import {
  activateAgentConfig,
  archiveAgentConfig,
  completeAgentReview,
  generateAgentScenarios,
  getAgentConfigWorkspace,
  reopenAgentConfig,
  resetAgentConfigConversation,
  saveAgentConfigField,
  sendAgentConfigMessage,
  skipAgentConfigQuestion,
  snoozeAgentReview,
  updateAgentScenario,
  validateAgentConfig,
} from "@/server/agent-config"

// CONFIGURATION CONVERSATIONNELLE : le client discute, l'Agent remplit la fiche. Le formulaire (écran « Former ») reste
// la même configuration : les deux écrans écrivent dans agent_profile, avec statuts, historique et validation obligatoire.

type Workspace = Extract<Awaited<ReturnType<typeof getAgentConfigWorkspace>>, { access: true }>
type FieldRow = Workspace["fields"][number]
type TurnResult = Awaited<ReturnType<typeof sendAgentConfigMessage>>
type Lang = "fr" | "en"

/** Clé de traduction calculée (états, statuts, sources) : le doute n'est pas possible, la clé existe par construction. */
const tKey = (s: string) => s as TKey

const SECTIONS = ["chat", "form", "recap", "tests", "review", "history"] as const
type Section = (typeof SECTIONS)[number]

const STATUS_CLASS: Record<FieldStatus, string> = {
  confirme: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  propose: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  incomplet: "bg-muted text-muted-foreground",
  a_verifier: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  interdit: "bg-rose-500/15 text-rose-700 dark:text-rose-400",
}

const STATE_CLASS: Record<ConfigState, string> = {
  brouillon: "bg-muted text-muted-foreground",
  a_verifier: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  valide: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  actif: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  archive: "bg-muted text-muted-foreground line-through",
}

export function AgentConfigStudio() {
  const { t } = useI18n()
  const [ws, setWs] = useState<Workspace | null>(null)
  const [section, setSection] = useState<Section>("chat")
  const [noAccess, setNoAccess] = useState(false)

  const reload = async () => {
    try {
      const r = await getAgentConfigWorkspace({ data: undefined })
      if (r.access) setWs(r)
      else setNoAccess(true)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  useEffect(() => {
    void reload()
  }, [])

  if (noAccess) return <p className="text-sm text-muted-foreground">{t("agent.locked.title")}</p>
  if (!ws) return <p className="p-6 text-sm text-muted-foreground">…</p>

  const tabs = [
    ["chat", MessagesSquareIcon, t("conf.tab.chat")],
    ["form", ListChecksIcon, t("conf.tab.form")],
    ["recap", ScrollTextIcon, t("conf.tab.recap")],
    ["tests", FlaskConicalIcon, t("conf.tab.tests")],
    ["review", ClockIcon, t("conf.tab.review")],
    ["history", HistoryIcon, t("conf.tab.history")],
  ] as const

  return (
    <div className="grid gap-5" data-testid="agent-config">
      <section className="grid gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_CLASS[ws.state as ConfigState]}`} data-testid="agent-config-state">
            {t(tKey(`conf.state.${ws.state}`))}
          </span>
          <span className="text-xs text-muted-foreground">
            {t("conf.progress")} : <span data-testid="agent-config-pct">{ws.progress.pct}</span> %
          </span>
          {ws.updatedAt && <span className="text-xs text-muted-foreground">· {t("conf.updatedOn", { date: formatDate(ws.updatedAt) })}</span>}
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, ws.progress.pct)}%` }} data-testid="agent-config-progress" />
        </div>
        {!ws.keyReady && <p className="text-xs text-muted-foreground">{t("conf.offline")}</p>}
      </section>

      <div className="flex gap-1 overflow-x-auto border-b" role="tablist" aria-label={t("conf.title")}>
        {tabs.map(([v, Icon, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={section === v}
            data-testid={`agent-config-tab-${v}`}
            onClick={() => setSection(v)}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm ${section === v ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            <Icon className="size-4" /> {label}
            {v === "review" && ws.review.due && <span className="size-2 rounded-full bg-primary" />}
          </button>
        ))}
      </div>

      {section === "chat" && <Conversation ws={ws} onDone={reload} />}
      {section === "form" && <ProfileForm ws={ws} onDone={reload} />}
      {section === "recap" && <RecapPanel ws={ws} onDone={reload} />}
      {section === "tests" && <ScenarioPanel ws={ws} onDone={reload} />}
      {section === "review" && <ReviewPanel ws={ws} onDone={reload} />}
      {section === "history" && <HistoryPanel ws={ws} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Conversation : le client parle, l'Agent remplit
// ---------------------------------------------------------------------------

function Conversation({ ws, onDone }: { ws: Workspace; onDone: () => Promise<void> }) {
  const { t } = useI18n()
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [turn, setTurn] = useState<TurnResult | null>(null)

  const send = async () => {
    const value = text.trim()
    if (!value || busy) return
    setBusy(true)
    setTurn(null)
    try {
      const r = await sendAgentConfigMessage({ data: { text: value } })
      setTurn(r)
      setText("")
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const skip = async (key: string) => {
    try {
      await skipAgentConfigQuestion({ data: { key } })
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const reset = async () => {
    try {
      await resetAgentConfigConversation({ data: {} })
      setTurn(null)
      toast.ok(t("conf.chat.resetDone"))
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-4" data-testid="agent-config-chat">
      <div className="grid max-h-96 gap-3 overflow-y-auto">
        {ws.messages.length === 0 && <p className="text-sm text-muted-foreground">{t("conf.chat.empty")}</p>}
        {ws.messages.map((m) => (
          <div key={m.id} className={`grid gap-1 ${m.role === "user" ? "justify-items-end" : "justify-items-start"}`} data-testid="agent-config-message">
            <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
              {m.content}
              {m.updates.length > 0 && (
                <span className="mt-1 flex flex-wrap gap-1">
                  {m.updates.map((u) => (
                    <span key={u.key} className={`rounded px-1.5 text-xs ${STATUS_CLASS[(u.status as FieldStatus) ?? "propose"]}`}>
                      {ws.fields.find((f) => f.key === u.key)?.label.fr ?? u.key} · {FIELD_STATUS_LABELS[(u.status as FieldStatus) ?? "propose"].fr}
                    </span>
                  ))}
                </span>
              )}
            </div>
          </div>
        ))}
        {turn && turn.applied.length > 0 && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400" data-testid="agent-config-applied">
            {t("conf.chat.updated", { fields: turn.applied.map((a) => a.label).join(", ") })}
          </p>
        )}
        {turn && turn.rejected.length > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="agent-config-rejected">
            {t("conf.chat.rejected", { fields: turn.rejected.map((r) => ws.fields.find((f) => f.key === r.key)?.label.fr ?? r.key).join(", ") })}
          </p>
        )}
      </div>

      {turn && turn.asked.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {turn.asked.map((k) => (
            <Button key={k} size="sm" variant="ghost" onClick={() => void skip(k)}>
              {t("conf.chat.later")} · {ws.fields.find((f) => f.key === k)?.label.fr ?? k}
            </Button>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2">
        <Textarea
          rows={2}
          value={text}
          placeholder={t("conf.chat.placeholder")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
          data-testid="agent-config-input"
        />
        <Button disabled={busy || !text.trim()} onClick={() => void send()} data-testid="agent-config-send">
          <SendIcon /> {busy ? t("conf.chat.busy") : t("conf.chat.send")}
        </Button>
      </div>
      <div>
        <Button size="sm" variant="ghost" onClick={() => void reset()}>
          <Trash2Icon /> {t("conf.chat.reset")}
        </Button>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Fiche : les mêmes champs que « Former », avec leur statut
// ---------------------------------------------------------------------------

function StatusBadge({ status }: { status: FieldStatus }) {
  const { t } = useI18n()
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`} data-testid={`agent-config-status-${status}`}>
      {t(`conf.status.${status}`)}
    </span>
  )
}

function ProfileForm({ ws, onDone }: { ws: Workspace; onDone: () => Promise<void> }) {
  const { lang } = useI18n()
  const l = lang as Lang
  return (
    <div className="grid gap-4">
      {CONFIG_GROUPS.map((group) => {
        const rows = ws.fields.filter((f) => f.group === group)
        if (!rows.length) return null
        return (
          <section key={group} className="grid gap-3 rounded-xl border bg-card p-4" data-testid={`agent-config-group-${group}`}>
            <h3 className="font-semibold">{GROUP_LABELS[group][l]}</h3>
            {rows.map((f) => (
              <FieldRowEditor key={f.key} field={f} lang={l} onDone={onDone} />
            ))}
          </section>
        )
      })}
    </div>
  )
}

function FieldRowEditor({ field, lang, onDone }: { field: FieldRow; lang: Lang; onDone: () => Promise<void> }) {
  const { t } = useI18n()
  const [value, setValue] = useState(field.value)
  const [busy, setBusy] = useState(false)
  useEffect(() => setValue(field.value), [field.value])

  const save = async (v: string) => {
    if (busy || v === field.value) return
    setBusy(true)
    try {
      await saveAgentConfigField({ data: { key: field.key, value: v } })
      toast.ok(t("conf.form.saved"))
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const languages = field.store === "languages" ? field.choices ?? [] : null

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm font-medium" htmlFor={`conf-${field.key}`}>
          {field.label[lang]}
        </label>
        <StatusBadge status={field.status as FieldStatus} />
        {field.required && <span className="text-xs text-muted-foreground">{t("conf.form.requiredTag")}</span>}
        {field.private && <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-xs text-rose-700 dark:text-rose-400">{t("conf.form.privateTag")}</span>}
        {field.commercial && <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-xs text-blue-700 dark:text-blue-400">{t("conf.form.commercialTag")}</span>}
      </div>
      {field.hint && <p className="text-xs text-muted-foreground">{field.hint[lang]}</p>}
      {field.kind === "long" && (
        <Textarea id={`conf-${field.key}`} rows={3} value={value} maxLength={3000} onBlur={(e) => void save(e.target.value)} onChange={(e) => setValue(e.target.value)} data-testid={`agent-config-field-${field.key}`} />
      )}
      {field.kind === "enum" && (
        <select
          id={`conf-${field.key}`}
          className="h-9 rounded-md border bg-transparent px-3 text-sm"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            void save(e.target.value)
          }}
          data-testid={`agent-config-field-${field.key}`}
        >
          <option value="">—</option>
          {(field.choices ?? []).map((c) => (
            <option key={c.value} value={c.value}>
              {c.label[lang]}
            </option>
          ))}
        </select>
      )}
      {languages && (
        <div className="flex flex-wrap gap-3">
          {languages.map((c) => {
            const checked = value.split(",").map((x) => x.trim().toLowerCase()).includes(c.value)
            return (
              <label key={c.value} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    const next = new Set(value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))
                    if (e.target.checked) next.add(c.value)
                    else next.delete(c.value)
                    const v = [...next].join(", ")
                    setValue(v)
                    void save(v)
                  }}
                />
                {c.label[lang]}
              </label>
            )
          })}
        </div>
      )}
      {field.kind === "text" && (
        <Input
          id={`conf-${field.key}`}
          value={value}
          maxLength={500}
          onBlur={(e) => void save(e.target.value)}
          onChange={(e) => setValue(e.target.value)}
          data-testid={`agent-config-field-${field.key}`}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Récapitulatif avant validation + activation
// ---------------------------------------------------------------------------

function RecapPanel({ ws, onDone }: { ws: Workspace; onDone: () => Promise<void> }) {
  const { t, lang } = useI18n()
  const [busy, setBusy] = useState(false)
  const recap: RecapSection[] = buildRecap(ws.config, lang as Lang, ws.statuses as StatusMap)

  const validate = async () => {
    setBusy(true)
    try {
      await validateAgentConfig({ data: {} })
      toast.ok(t("conf.recap.validated", { date: formatDate(new Date().toISOString()) }))
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const activate = async () => {
    setBusy(true)
    try {
      await activateAgentConfig({ data: {} })
      toast.ok(t("conf.activate.ok"))
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const archive = async () => {
    setBusy(true)
    try {
      await archiveAgentConfig({ data: {} })
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const reopen = async () => {
    setBusy(true)
    try {
      await reopenAgentConfig({ data: {} })
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const state = ws.state as ConfigState
  return (
    <div className="grid gap-4">
      <section className="grid gap-3 rounded-xl border bg-card p-4" data-testid="agent-config-recap">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{t("conf.tab.recap")}</h3>
          <div className="flex flex-wrap gap-2">
            {state !== "archive" && state !== "actif" && (
              <Button size="sm" disabled={busy || !ws.activation.ok} onClick={() => void validate()} data-testid="agent-config-validate">
                <CheckIcon /> {t("conf.recap.validate")}
              </Button>
            )}
            {state === "valide" && (
              <Button size="sm" disabled={busy || !ws.activation.ok} onClick={() => void activate()} data-testid="agent-config-activate">
                {t("conf.activate")}
              </Button>
            )}
            {state === "actif" && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void archive()} data-testid="agent-config-archive">
                {t("conf.archive")}
              </Button>
            )}
            {(state === "a_verifier" || state === "valide") && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void reopen()} data-testid="agent-config-reopen">
                {t("conf.reopen")}
              </Button>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("conf.recap.hint")}</p>
        {ws.validatedAt && <p className="text-xs text-emerald-700 dark:text-emerald-400">{t("conf.recap.validated", { date: formatDate(ws.validatedAt) })}</p>}
        {!ws.activation.ok && (
          <div className="grid gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="agent-config-blockers">
            <p className="font-medium">{t("conf.activate.blocked")}</p>
            <ul className="list-inside list-disc text-muted-foreground">
              {ws.activation.reasons.map((r) => (
                <li key={r}>{t(tKey(`conf.activate.reason.${r}`))}</li>
              ))}
            </ul>
          </div>
        )}
        {recap.map((s) => (
          <div key={s.group} className="grid gap-2">
            <h4 className="text-sm font-semibold">{s.title}</h4>
            <div className="grid gap-1.5">
              {s.items.map((item) => (
                <div key={item.key} className="flex flex-wrap items-center gap-2 text-sm" data-testid={`agent-config-recap-${item.key}`}>
                  <span className="text-muted-foreground">{item.label}</span>
                  <span className="min-w-0 flex-1 break-words">{item.value || "—"}</span>
                  <StatusBadge status={item.status} />
                  {item.private && <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-xs text-rose-700 dark:text-rose-400">{t("conf.form.privateTag")}</span>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
      <HealthCard ws={ws} />
    </div>
  )
}

function HealthCard({ ws }: { ws: Workspace }) {
  const { t, lang } = useI18n()
  const l = lang as Lang
  const labelOf = (key: string) => ws.fields.find((f) => f.key === key)?.label[l] ?? key
  const groups = [
    ["conf.health.incomplete", ws.health.incomplete],
    ["conf.health.contradictions", ws.health.contradictions],
    ["conf.health.neverConfirmed", ws.health.neverConfirmed],
    ["conf.health.stale", ws.health.stale],
  ] as const
  const any = groups.some(([, keys]) => keys.length > 0) || ws.health.recentChanges.length > 0
  return (
    <section className="grid gap-2 rounded-xl border bg-card p-4" data-testid="agent-config-health">
      <h3 className="flex items-center gap-1.5 font-semibold">
        <ScrollTextIcon className="size-4 text-primary" /> {t("conf.tab.review")}
      </h3>
      {!any ? (
        <p className="text-sm text-muted-foreground">{t("conf.health.none")}</p>
      ) : (
        groups.map(([title, keys]) =>
          keys.length ? (
            <div key={title} className="grid gap-1">
              <p className="text-sm font-medium">{t(title)}</p>
              <p className="text-sm text-muted-foreground">{keys.map(labelOf).join(", ")}</p>
            </div>
          ) : null,
        )
      )}
      {ws.health.recentChanges.length > 0 && (
        <div className="grid gap-1">
          <p className="text-sm font-medium">{t("conf.health.recent")}</p>
          <p className="text-sm text-muted-foreground">
            {ws.health.recentChanges.slice(0, 5).map((c) => labelOf(c.fieldKey)).join(", ")}
          </p>
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Scénarios de test avant activation
// ---------------------------------------------------------------------------

function ScenarioPanel({ ws, onDone }: { ws: Workspace; onDone: () => Promise<void> }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const generate = async () => {
    setBusy(true)
    try {
      await generateAgentScenarios({ data: {} })
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const save = async (id: string, expected: string, status: "proposed" | "approved" | "rejected") => {
    setBusy(true)
    try {
      await updateAgentScenario({ data: { id, expected, status } })
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-4" data-testid="agent-config-tests">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">{t("conf.tab.tests")}</h3>
          <p className="text-sm text-muted-foreground">{t("conf.tests.hint")}</p>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void generate()} data-testid="agent-config-tests-generate">
          <FlaskConicalIcon /> {ws.scenarios.length ? t("conf.tests.regenerate") : t("conf.tests.generate")}
        </Button>
      </div>
      {ws.scenarios.map((s) => {
        const draft = drafts[s.id] ?? s.expected
        return (
          <div key={s.id} className="grid gap-2 rounded-lg border p-3" data-testid={`agent-config-scenario-${s.intent}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{s.intent}</Badge>
              <span className={`text-xs ${s.status === "approved" ? "text-emerald-600 dark:text-emerald-400" : s.status === "rejected" ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground"}`}>
                {t(tKey(`conf.tests.${s.status}`))}
              </span>
            </div>
            <p className="text-sm font-medium">{s.question}</p>
            <Textarea
              rows={2}
              value={draft}
              onChange={(e) => setDrafts({ ...drafts, [s.id]: e.target.value })}
              aria-label={t("conf.tests.expected")}
              data-testid={`agent-config-scenario-expected-${s.intent}`}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => void save(s.id, draft, "approved")}>
                <CheckIcon /> {t("conf.tests.approve")}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(s.id, draft, "rejected")}>
                {t("conf.tests.reject")}
              </Button>
            </div>
          </div>
        )
      })}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Vérification périodique : proposée, jamais imposée
// ---------------------------------------------------------------------------

function ReviewPanel({ ws, onDone }: { ws: Workspace; onDone: () => Promise<void> }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [answers, setAnswers] = useState<Record<string, string>>({})

  const finish = async () => {
    setBusy(true)
    try {
      await completeAgentReview({ data: { answers } })
      toast.ok(t("conf.review.done"))
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const snooze = async () => {
    setBusy(true)
    try {
      await snoozeAgentReview({ data: {} })
      await onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-4" data-testid="agent-config-review">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{t("conf.tab.review")}</h3>
        {ws.review.due && <Badge>{t("conf.review.due")}</Badge>}
        {ws.review.doneCount > 0 && <span className="text-xs text-muted-foreground">{t("conf.review.doneCount", { n: ws.review.doneCount })}</span>}
      </div>
      <p className="text-sm text-muted-foreground">{t("conf.review.hint")}</p>
      <div className="grid gap-3">
        {ws.review.questions.map((q) => (
          <div key={q.key} className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor={`review-${q.key}`}>
              {q.label}
            </label>
            <Input id={`review-${q.key}`} value={answers[q.key] ?? ""} placeholder={t("conf.review.answerPlaceholder")} maxLength={2000} onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })} data-testid={`agent-config-review-${q.key}`} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void finish()} data-testid="agent-config-review-finish">
          <CheckIcon /> {t("conf.review.finish")}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void snooze()} data-testid="agent-config-review-later">
          {t("conf.review.later")}
        </Button>
      </div>
      {ws.review.lastDoneAt && <p className="text-xs text-muted-foreground">{t("conf.updatedOn", { date: formatDate(ws.review.lastDoneAt) })}</p>}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Historique des changements
// ---------------------------------------------------------------------------

function HistoryPanel({ ws }: { ws: Workspace }) {
  const { t, lang } = useI18n()
  const l = lang as Lang
  const labelOf = (key: string) => ws.fields.find((f) => f.key === key)?.label[l] ?? key
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4" data-testid="agent-config-history">
      <h3 className="font-semibold">{t("conf.tab.history")}</h3>
      {ws.changes.length === 0 && <p className="text-sm text-muted-foreground">{t("conf.history.empty")}</p>}
      {ws.changes.map((c, i) => (
        <div key={`${c.fieldKey}-${c.createdAt}-${i}`} className="grid gap-1 rounded-lg border p-3 text-sm" data-testid="agent-config-change">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{labelOf(c.fieldKey)}</span>
            <span className="text-xs text-muted-foreground">{formatDate(c.createdAt)}</span>
            <span className="text-xs text-muted-foreground">
              {t("conf.history.by", { author: c.authorName || "—" })} · {t(`conf.history.via.${c.source}`)}
            </span>
            <span className={`text-xs ${c.confirmed ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>{c.confirmed ? t("conf.history.confirmed") : t("conf.history.notConfirmed")}</span>
          </div>
          {c.oldValue && <p className="break-words text-muted-foreground line-through">{c.oldValue}</p>}
          <p className="break-words">{c.newValue}</p>
        </div>
      ))}
    </section>
  )
}
