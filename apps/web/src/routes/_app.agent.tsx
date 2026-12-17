import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router"
import { ArrowLeftIcon, BotIcon, CheckIcon, FileTextIcon, GlobeIcon, GraduationCapIcon, ImageIcon, LockIcon, MessagesSquareIcon, PlusIcon, SettingsIcon, SparklesIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { EmptyState, Field, PageHeader } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDate } from "@/lib/format"
import {
  DOCUMENT_TYPES,
  GENERAL_QUESTIONS,
  LANGUAGES,
  LANGUAGE_LABELS,
  MAX_DOCUMENTS,
  MAX_DOCUMENT_BYTES,
  SECTORS,
  SECTOR_LABELS,
  SECTOR_QUESTIONS,
  TONES,
  TONE_LABELS,
} from "@/lib/agent-profile"
import type { Faq, MissingKey, Offer, Question, Sector } from "@/lib/agent-profile"
import { deleteAgentDocument, draftAgentSummary, getAgentProfile, saveAgentProfile, saveAgentSummary, scanAgentWebsite, uploadAgentDocument } from "@/server/agent"
import { getAgentSettings, listAgentChats } from "@/server/agent-chat"
import { AgentChat } from "@/components/agent/agent-chat"


import { MediaLibrary } from "@/components/agent/media-library"
import { PriceGridEditor } from "@/components/agent/price-grid-editor"
import { sanitizeGrid } from "@/lib/price-grid"
import { playbookFor } from "@/lib/sales-playbooks"
import { listMedia } from "@/server/media-fns"
import { AgentSettingsPanel } from "@/components/agent/agent-settings"
import { AgentConfigStudio } from "@/components/agent/agent-config-studio"
import { addOwnerAnswerToFaq, dismissFaqCandidate, getOwnerQuestions } from "@/server/faq-review"

const STEPS = ["sector", "company", "business", "offers", "faq", "documents", "summary"] as const
type Step = (typeof STEPS)[number]
const STEP_OF: Record<MissingKey, Step> = {
  sector: "sector",
  general: "company",
  sectorQuestions: "business",
  offers: "offers",
  faq: "faq",
  documents: "documents",
  summary: "summary",
}

const VIEWS = ["chat", "config", "former", "biblio", "reglages"] as const

export const Route = createFileRoute("/_app/agent")({
  validateSearch: z.object({ etape: z.enum(STEPS).optional().catch(undefined), vue: z.enum(VIEWS).optional().catch(undefined), org: z.string().optional() }),
  loaderDeps: ({ search }) => ({ org: search.org }),
  loader: async ({ deps }) => {
    const profile = await getAgentProfile({ data: { org: deps.org } })
    if (!profile.access || profile.adminFor) return { profile, settings: null, chats: [], library: null }
    const [settings, chats, library] = await Promise.all([getAgentSettings(), listAgentChats(), listMedia()])
    return { profile, settings, chats, library }
  },
  errorComponent: ({ error }) => (
    <EmptyState
      title={errorMessage(error)}
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/dashboard" />}>
          <ArrowLeftIcon /> Flowproodz
        </Button>
      }
    />
  ),
  component: AgentPage,
})

const useProfile = () => Route.useLoaderData().profile

const CONTACT = "contact@proodz.com"

function AgentPage() {
  const { profile, settings, chats, library } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { t } = useI18n()
  if (profile.access && profile.adminFor)
    return (
      <div className="grid max-w-5xl gap-5">
        <PageHeader title={t("agent.admin.title", { name: profile.orgName })} description={t("agent.admin.hint")} />
        <Setup />
      </div>
    )
  if (!profile.access || !settings) return <Locked />
  const trained = !profile.completeness.missing.includes("summary")
  // Première visite : former l'Agent ; ensuite, discuter avec lui.
  const view = search.vue ?? (trained ? "chat" : "former")
  const tabs = [
    ["chat", MessagesSquareIcon, t("agent.tab.chat")],
    ["config", SparklesIcon, t("agent.tab.config")],
    ["former", GraduationCapIcon, t("agent.tab.train")],
    ["biblio", ImageIcon, t("agent.tab.library")],
    ["reglages", SettingsIcon, t("agent.tab.settings")],
  ] as const
  return (
    <div className="grid max-w-5xl gap-5">
      <PageHeader title={t("agent.title")} description={t("agent.subtitle")} />
      <div className="flex gap-1 overflow-x-auto border-b" role="tablist" aria-label={t("agent.title")}>
        {tabs.map(([v, Icon, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            data-testid={`agent-tab-${v}`}
            onClick={() => void navigate({ search: { vue: v } })}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm ${view === v ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            <Icon className="size-4" /> {label}
            {v === "former" && <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{profile.completeness.score} %</span>}
          </button>
        ))}
      </div>
      {view === "chat" && <AgentChat chats={chats} keyReady={settings.keyReady} demo={profile.demo} demoLeft={settings.demoLeft} trained={trained} />}
      {view === "config" && <AgentConfigStudio />}
      {view === "former" && <Setup />}
      {view === "biblio" && library?.access && <MediaLibrary items={library.items} canEdit={library.canEdit} maxFileBytes={library.maxFileBytes} />}
      {view === "reglages" && <AgentSettingsPanel settings={settings.settings} usage={settings.usage} canEdit={settings.canEdit} />}
    </div>
  )
}

function Locked() {
  const { t } = useI18n()
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${CONTACT}&su=${encodeURIComponent(t("agent.locked.mailSubject"))}`
  return (
    <div className="grid max-w-3xl gap-5">
      <PageHeader title={t("agent.title")} description={t("agent.subtitle")} />
      <section className="grid gap-4 rounded-xl border bg-card p-6" data-testid="agent-locked">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <LockIcon className="size-5" />
          </span>
          <div>
            <h2 className="font-semibold">{t("agent.locked.title")}</h2>
            <p className="text-sm text-muted-foreground">{t("agent.locked.hint")}</p>
          </div>
        </div>
        <ul className="grid gap-2 text-sm">
          {(["1", "2", "3", "4"] as const).map((k) => (
            <li key={k} className="flex gap-2">
              <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" /> {t(`agent.locked.point${k}`)}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => window.open(gmail, "_blank", "noopener")}>
            <SparklesIcon /> {t("agent.locked.cta")}
          </Button>
          <span className="text-sm text-muted-foreground">{CONTACT}</span>
        </div>
      </section>
    </div>
  )
}

function Setup() {
  const data = useProfile()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { t } = useI18n()
  const [nonce, setNonce] = useState(0)
  if (!data.access) return null
  const { profile, completeness, canEdit } = data
  const done: Record<Step, boolean> = {
    sector: !completeness.missing.includes("sector"),
    company: !completeness.missing.includes("general"),
    business: !completeness.missing.includes("sectorQuestions"),
    offers: !completeness.missing.includes("offers"),
    faq: !completeness.missing.includes("faq"),
    documents: !completeness.missing.includes("documents"),
    summary: !completeness.missing.includes("summary"),
  }
  const step: Step = search.etape ?? (completeness.missing[0] ? STEP_OF[completeness.missing[0]] : "sector")
  const go = (s: Step) => void navigate({ search: (prev) => ({ ...prev, vue: "former", etape: s }), resetScroll: false })
  const next = () => {
    const i = STEPS.indexOf(step)
    if (i < STEPS.length - 1) go(STEPS[i + 1]!)
  }

  return (
    <>
      <section className="grid gap-3 rounded-xl border bg-card p-5" data-testid="agent-score">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <BotIcon className="size-5" />
            </span>
            <div>
              <h2 className="font-semibold">{t("agent.score.title", { score: completeness.score })}</h2>
              <p className="text-sm text-muted-foreground">{completeness.score === 100 ? t("agent.score.full") : t("agent.score.hint")}</p>
            </div>
          </div>
          <span className="text-2xl font-semibold tabular-nums" data-testid="agent-score-value">
            {completeness.score} %
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completeness.score} aria-label={t("agent.score.aria")}>
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${completeness.score}%` }} />
        </div>
        {!canEdit && <p className="text-sm text-muted-foreground">{t("agent.readOnly")}</p>}
        {data.demo && <p className="text-xs text-muted-foreground">{t("agent.demoNote")}</p>}
      </section>

      {!data.demo && <WebsiteScanPanel canEdit={canEdit} onScanned={() => setNonce((n) => n + 1)} />}

      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label={t("agent.steps")} className="flex gap-2 overflow-x-auto pb-1 lg:grid lg:content-start lg:overflow-visible">
          {STEPS.map((s, i) => (
            <button
              key={s}
              type="button"
              onClick={() => go(s)}
              aria-current={s === step ? "step" : undefined}
              data-testid={`agent-step-${s}`}
              className={`flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${s === step ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted"}`}
            >
              <span className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] ${done[s] ? "bg-emerald-600 text-white" : "border text-muted-foreground"}`} aria-hidden>
                {done[s] ? <CheckIcon className="size-3" /> : i + 1}
              </span>
              {t(`agent.step.${s}` as TKey)}
              {done[s] && <span className="sr-only"> — {t("onb.done")}</span>}
            </button>
          ))}
        </nav>

        <div className="min-w-0">
          {step === "sector" && <SectorStep key={`sector-${profile.sector}-${nonce}`} onDone={next} />}
          {step === "company" && <CompanyStep key={`company-${nonce}`} onDone={next} />}
          {step === "business" && <BusinessStep key={`business-${profile.sector}-${nonce}`} onDone={next} goSector={() => go("sector")} />}
          {step === "offers" && <OffersStep key={`offers-${nonce}`} onDone={next} />}
          {step === "faq" && (
            <div className="grid gap-5">
              <FaqCandidatesCard onChanged={() => setNonce((n) => n + 1)} />
              <FaqStep key={`faq-${nonce}`} onDone={next} />
            </div>
          )}
          {step === "documents" && <DocumentsStep onDone={next} />}
          {step === "summary" && <SummaryStep key={`summary-${data.validatedAt ? String(data.validatedAt) : "none"}`} />}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("agent.nextPart")}</p>
    </>
  )
}

/** Scan à la demande du site web du client : pré-remplit secteur, activité et offres (sans écraser ce qui est déjà rempli). */
function WebsiteScanPanel({ canEdit, onScanned }: { canEdit: boolean; onScanned: () => void }) {
  const data = useProfile()
  const router = useRouter()
  const { t } = useI18n()
  const org = Route.useSearch().org
  const [url, setUrl] = useState(data.access ? (data.profile.websiteUrl ?? "") : "")
  const [busy, setBusy] = useState(false)
  if (!data.access || !canEdit) return null
  const scan = async () => {
    if (!url.trim()) return
    setBusy(true)
    try {
      await scanAgentWebsite({ data: { url: url.trim(), org } })
      toast.ok(t("agent.website.done"))
      await router.invalidate()
      onScanned()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-5" data-testid="agent-website-scan">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <GlobeIcon className="size-5" />
        </span>
        <div>
          <h2 className="font-semibold">{t("agent.website.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("agent.website.hint")}</p>
        </div>
      </div>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault()
          void scan()
        }}
      >
        <Input
          aria-label={t("agent.website.url")}
          placeholder="www.monentreprise.tn"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={busy}
          data-testid="agent-website-url"
        />
        <Button type="submit" variant="outline" disabled={busy || !url.trim()} data-testid="agent-website-scan-btn">
          <SparklesIcon /> {busy ? t("agent.website.scanning") : t("agent.website.scan")}
        </Button>
      </form>
      {data.profile.websiteScannedAt && (
        <p className="text-xs text-muted-foreground">{t("agent.website.scannedOn", { date: formatDate(new Date(data.profile.websiteScannedAt).toISOString().slice(0, 10)) })}</p>
      )}
    </section>
  )
}

/** Cadre commun d'une étape : titre, explication, contenu et bouton « Enregistrer et continuer ». */
function StepCard({ title, hint, children, onSave, saveLabel }: { title: string; hint: string; children: ReactNode; onSave?: () => Promise<unknown>; saveLabel?: string }) {
  const data = useProfile()
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const canEdit = data.access && data.canEdit
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!onSave || !canEdit) return
        setBusy(true)
        try {
          await onSave()
        } catch (err) {
          toast.error(errorMessage(err))
        } finally {
          setBusy(false)
        }
      }}
    >
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <fieldset disabled={!canEdit} className="grid min-w-0 gap-4">
        {children}
      </fieldset>
      {onSave && canEdit && (
        <div className="flex justify-end">
          <Button type="submit" disabled={busy} data-testid="agent-save">
            {saveLabel ?? t("agent.saveNext")}
          </Button>
        </div>
      )}
    </form>
  )
}

function useSave() {
  const router = useRouter()
  const { t } = useI18n()
  const org = Route.useSearch().org
  return async (patch: Omit<Parameters<typeof saveAgentProfile>[0]["data"], "org">, after: () => void) => {
    await saveAgentProfile({ data: { ...patch, org } })
    toast.ok(t("agent.saved"))
    await router.invalidate()
    after()
  }
}

function SectorStep({ onDone }: { onDone: () => void }) {
  const data = useProfile()
  const { t, lang } = useI18n()
  const save = useSave()
  const [sector, setSector] = useState<Sector | null>(data.access ? data.profile.sector : null)
  return (
    <StepCard
      title={t("agent.sector.title")}
      hint={t("agent.sector.hint")}
      onSave={async () => {
        if (!sector) throw new Error(t("agent.sector.required"))
        await save({ sector }, onDone)
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label={t("agent.sector.title")}>
        {SECTORS.map((s) => (
          <label key={s} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${sector === s ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted"}`}>
            <input type="radio" name="sector" value={s} className="size-4 accent-[#FC5F00]" checked={sector === s} onChange={() => setSector(s)} />
            {SECTOR_LABELS[s][lang]}
          </label>
        ))}
      </div>
    </StepCard>
  )
}

function QuestionField({ q, value, onChange, extra }: { q: Question; value: string; onChange: (v: string) => void; extra?: ReactNode }) {
  const { lang } = useI18n()
  const id = `aq-${q.key}`
  return (
    <Field label={`${q.label[lang]}${q.required ? " *" : ""}`} htmlFor={id}>
      {q.long ? (
        <Textarea id={id} rows={3} maxLength={3000} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input id={id} maxLength={3000} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      {q.hint && <p className="text-xs text-muted-foreground">{q.hint[lang]}</p>}
      {extra}
    </Field>
  )
}

function useAnswers(keys: string[]) {
  const data = useProfile()
  const init = data.access ? data.profile.answers : {}
  const [answers, setAnswers] = useState<Record<string, string>>(Object.fromEntries(keys.map((k) => [k, init[k] ?? ""])))
  return [answers, (k: string, v: string) => setAnswers((a) => ({ ...a, [k]: v }))] as const
}

const missingRequired = (qs: Question[], answers: Record<string, string>) => qs.filter((q) => q.required && !(answers[q.key] ?? "").trim())

function CompanyStep({ onDone }: { onDone: () => void }) {
  const data = useProfile()
  const { t, lang } = useI18n()
  const save = useSave()
  const [answers, setAnswer] = useAnswers(GENERAL_QUESTIONS.map((q) => q.key))
  const playbook = playbookFor(data.access ? data.profile.sector : null)
  const [tone, setTone] = useState(data.access ? data.profile.tone : "vous_chaleureux")
  const [languages, setLanguages] = useState<string[]>(data.access ? data.profile.languages : ["fr"])
  return (
    <StepCard
      title={t("agent.company.title")}
      hint={t("agent.company.hint")}
      onSave={async () => {
        const miss = missingRequired(GENERAL_QUESTIONS, answers)
        if (miss.length) throw new Error(t("agent.requiredMissing", { list: miss.map((q) => q.label[lang]).join(" · ") }))
        await save({ answers, tone: tone as (typeof TONES)[number], languages: languages as (typeof LANGUAGES)[number][] }, onDone)
      }}
    >
      {GENERAL_QUESTIONS.map((q) => (
        <QuestionField
          key={q.key}
          q={q}
          value={answers[q.key] ?? ""}
          onChange={(v) => setAnswer(q.key, v)}
          extra={
            q.key === "sales_process" && playbook ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                data-testid="agent-playbook-insert"
                onClick={() => {
                  if (!(answers.sales_process ?? "").trim() || window.confirm(t("agent.playbook.confirm"))) setAnswer("sales_process", playbook)
                }}
              >
                <SparklesIcon /> {t("agent.playbook.insert")}
              </Button>
            ) : null
          }
        />
      ))}
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{t("agent.company.tone")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {TONES.map((x) => (
            <label key={x} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${tone === x ? "border-primary bg-primary/5" : ""}`}>
              <input type="radio" name="tone" className="size-4 accent-[#FC5F00]" checked={tone === x} onChange={() => setTone(x)} />
              {TONE_LABELS[x][lang]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{t("agent.company.languages")}</legend>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map((l) => (
            <label key={l} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${languages.includes(l) ? "border-primary bg-primary/5" : ""}`}>
              <input
                type="checkbox"
                className="size-4 accent-[#FC5F00]"
                checked={languages.includes(l)}
                onChange={(e) => setLanguages((cur) => (e.target.checked ? [...cur, l] : cur.filter((x) => x !== l)))}
              />
              {LANGUAGE_LABELS[l][lang]}
            </label>
          ))}
        </div>
      </fieldset>
    </StepCard>
  )
}

function BusinessStep({ onDone, goSector }: { onDone: () => void; goSector: () => void }) {
  const data = useProfile()
  const { t, lang } = useI18n()
  const save = useSave()
  const sector = data.access ? data.profile.sector : null
  const qs = sector ? SECTOR_QUESTIONS[sector] : []
  const [answers, setAnswer] = useAnswers(qs.map((q) => q.key))
  if (!sector)
    return (
      <StepCard title={t("agent.business.title")} hint={t("agent.business.noSector")}>
        <Button type="button" variant="outline" className="w-fit" onClick={goSector}>
          {t("agent.business.chooseSector")}
        </Button>
      </StepCard>
    )
  return (
    <StepCard
      title={t("agent.business.titleSector", { sector: SECTOR_LABELS[sector][lang] })}
      hint={qs.length ? t("agent.business.hint") : t("agent.business.none")}
      onSave={async () => {
        const miss = missingRequired(qs, answers)
        if (miss.length) throw new Error(t("agent.requiredMissing", { list: miss.map((q) => q.label[lang]).join(" · ") }))
        await save({ answers }, onDone)
      }}
    >
      {qs.map((q) => (
        <QuestionField key={q.key} q={q} value={answers[q.key] ?? ""} onChange={(v) => setAnswer(q.key, v)} />
      ))}
    </StepCard>
  )
}

function OffersStep({ onDone }: { onDone: () => void }) {
  const data = useProfile()
  const { t } = useI18n()
  const save = useSave()
  const init = data.access ? data.profile.offers : []
  const [rows, setRows] = useState<Offer[]>(init.length ? init : [{ name: "", price: "", description: "" }])
  const set = (i: number, patch: Partial<Offer>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <StepCard
      title={t("agent.offers.title")}
      hint={t("agent.offers.hint")}
      onSave={async () => {
        if (!rows.some((r) => r.name.trim())) throw new Error(t("agent.offers.required"))
        if (rows.some((r) => r.name.trim() && r.grid && (!sanitizeGrid(r.grid) || sanitizeGrid(r.grid)!.options.length !== r.grid.options.length))) throw new Error(t("agrid.invalid"))
        if (rows.some((r) => r.name.trim() && r.discountRule === "margin" && !(r.marginPct && r.marginPct >= 1 && r.marginPct <= 50))) throw new Error(t("agent.rules.marginMissing"))
        await save({ offers: rows }, onDone)
      }}
    >
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_160px_auto]" data-testid="agent-offer">
          <Input aria-label={`${t("agent.offers.name")} ${i + 1}`} placeholder={t("agent.offers.name")} maxLength={150} value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
          <Input aria-label={`${t("agent.offers.price")} ${i + 1}`} placeholder={t("agent.offers.pricePh")} maxLength={80} value={r.price} onChange={(e) => set(i, { price: e.target.value })} />
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`${t("agent.remove")} ${i + 1}`} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} disabled={rows.length === 1}>
            <Trash2Icon />
          </Button>
          <Textarea
            className="sm:col-span-3"
            rows={2}
            aria-label={`${t("agent.offers.description")} ${i + 1}`}
            placeholder={t("agent.offers.description")}
            maxLength={500}
            value={r.description}
            onChange={(e) => set(i, { description: e.target.value })}
          />
          <div className="grid gap-2 sm:col-span-3 sm:grid-cols-3" data-testid="agent-offer-rules">
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t("agent.rules.price")}
              <select
                className="h-9 rounded-md border bg-background px-2 text-sm text-foreground"
                value={r.priceRule ?? ""}
                onChange={(e) => set(i, { priceRule: (e.target.value || undefined) as Offer["priceRule"] })}
                data-testid="agent-rule-price"
              >
                <option value="">{t("agent.rules.price.auto")}</option>
                <option value="direct">{t("agent.rules.price.direct")}</option>
                <option value="indicative">{t("agent.rules.price.indicative")}</option>
                <option value="quote">{t("agent.rules.price.quote")}</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t("agent.rules.discount")}
              <select
                className="h-9 rounded-md border bg-background px-2 text-sm text-foreground"
                value={r.discountRule ?? ""}
                onChange={(e) => set(i, { discountRule: (e.target.value || undefined) as Offer["discountRule"] })}
                data-testid="agent-rule-discount"
              >
                <option value="">{t("agent.rules.discount.default")}</option>
                <option value="owner">{t("agent.rules.discount.owner")}</option>
                <option value="margin">{t("agent.rules.discount.margin")}</option>
                <option value="none">{t("agent.rules.discount.none")}</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t("agent.rules.askFirst")}
              <Input
                maxLength={150}
                placeholder={t("agent.rules.askFirstPh")}
                value={r.askFirst ?? ""}
                onChange={(e) => set(i, { askFirst: e.target.value })}
                aria-label={`${t("agent.rules.askFirst")} ${i + 1}`}
              />
            </label>
          </div>
          <PriceGridEditor grid={r.grid} onChange={(g) => set(i, { grid: g })} />
          {r.discountRule === "margin" && (
            <div className="grid gap-2 rounded-md border border-primary/30 bg-primary/5 p-3 sm:col-span-3 sm:grid-cols-[160px_1fr]" data-testid="agent-offer-margin">
              <label className="grid gap-1 text-xs text-muted-foreground">
                {t("agent.rules.marginPct")}
                <Input
                  type="number"
                  min={1}
                  max={50}
                  step={1}
                  value={r.marginPct ?? ""}
                  onChange={(e) => set(i, { marginPct: e.target.value === "" ? undefined : Math.round(Number(e.target.value)) })}
                  aria-label={`${t("agent.rules.marginPct")} ${i + 1}`}
                  data-testid="agent-rule-margin"
                />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                {t("agent.rules.counterpart")}
                <Input maxLength={150} placeholder={t("agent.rules.counterpartPh")} value={r.counterpart ?? ""} onChange={(e) => set(i, { counterpart: e.target.value })} aria-label={`${t("agent.rules.counterpart")} ${i + 1}`} />
              </label>
              <p className="text-xs text-muted-foreground sm:col-span-2">{t("agent.rules.marginHint")}</p>
            </div>
          )}
        </div>
      ))}
      <Button type="button" variant="outline" className="w-fit" onClick={() => setRows((r) => [...r, { name: "", price: "", description: "" }])}>
        <PlusIcon /> {t("agent.offers.add")}
      </Button>
    </StepCard>
  )
}

/** La base de connaissances grandit toute seule : les questions posées au propriétaire (ask_owner), celles en attente
 * et celles déjà répondues qu'il peut ajouter en un clic à la FAQ (relecture possible avant d'ajouter). */
function FaqCandidatesCard({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n()
  const router = useRouter()
  const [st, setSt] = useState<Awaited<ReturnType<typeof getOwnerQuestions>> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, { q: string; a: string }>>({})
  const load = async () => {
    const r = await getOwnerQuestions()
    setSt(r)
    setDrafts((prev) => {
      const next = { ...prev }
      for (const c of r.candidates) if (!next[c.id]) next[c.id] = { q: c.question, a: c.answer }
      return next
    })
  }
  useEffect(() => {
    void load()
  }, [])
  if (!st || (!st.pending.length && !st.candidates.length)) return null

  const add = async (id: string) => {
    const d = drafts[id]
    if (!d?.q.trim() || !d?.a.trim()) return
    setBusy(id)
    try {
      await addOwnerAnswerToFaq({ data: { id, q: d.q.trim(), a: d.a.trim() } })
      toast.ok(t("agent.faqCandidates.added"))
      await router.invalidate()
      onChanged()
      await load()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }
  const dismiss = async (id: string) => {
    setBusy(id)
    try {
      await dismissFaqCandidate({ data: { id } })
      await load()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-4" data-testid="agent-faq-candidates">
      <div>
        <h3 className="flex items-center gap-1.5 font-semibold">
          <MessagesSquareIcon className="size-4 text-primary" /> {t("agent.faqCandidates.title")}
        </h3>
        <p className="text-sm text-muted-foreground">{t("agent.faqCandidates.hint")}</p>
      </div>

      {st.candidates.length > 0 && (
        <div className="grid gap-3">
          {st.candidates.map((c) => {
            const d = drafts[c.id] ?? { q: c.question, a: c.answer }
            return (
              <div key={c.id} className="grid gap-2 rounded-lg border p-3" data-testid="agent-faq-candidate">
                {c.contactName && <p className="text-xs text-muted-foreground">{t("agent.faqCandidates.from", { name: c.contactName })}</p>}
                <Input aria-label={t("agent.faq.question")} value={d.q} maxLength={300} onChange={(e) => setDrafts({ ...drafts, [c.id]: { ...d, q: e.target.value } })} />
                <Textarea aria-label={t("agent.faq.answer")} rows={2} value={d.a} maxLength={2000} onChange={(e) => setDrafts({ ...drafts, [c.id]: { ...d, a: e.target.value } })} />
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy === c.id} onClick={() => void add(c.id)} data-testid="agent-faq-candidate-add">
                    <PlusIcon /> {t("agent.faqCandidates.addToFaq")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy === c.id} onClick={() => void dismiss(c.id)}>
                    {t("agent.faqCandidates.ignore")}
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {st.pending.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t("agent.faqCandidates.pendingTitle")}</p>
          <ul className="grid gap-1 text-sm text-muted-foreground" data-testid="agent-faq-pending">
            {st.pending.map((p) => (
              <li key={p.id}>
                {p.contactName ? `${p.contactName} — ` : ""}
                {p.question}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t("agent.faqCandidates.pendingHint")}</p>
        </div>
      )}
    </section>
  )
}

function FaqStep({ onDone }: { onDone: () => void }) {
  const data = useProfile()
  const { t } = useI18n()
  const save = useSave()
  const init = data.access ? data.profile.faq : []
  const blank = { q: "", a: "" }
  const [rows, setRows] = useState<Faq[]>(init.length ? init : [blank, blank, blank])
  const set = (i: number, patch: Partial<Faq>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <StepCard title={t("agent.faq.title")} hint={t("agent.faq.hint")} onSave={() => save({ faq: rows }, onDone)}>
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 rounded-lg border p-3" data-testid="agent-faq">
          <div className="flex gap-2">
            <Input aria-label={`${t("agent.faq.question")} ${i + 1}`} placeholder={t("agent.faq.question")} maxLength={300} value={r.q} onChange={(e) => set(i, { q: e.target.value })} />
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`${t("agent.remove")} ${i + 1}`} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} disabled={rows.length === 1}>
              <Trash2Icon />
            </Button>
          </div>
          <Textarea rows={2} aria-label={`${t("agent.faq.answer")} ${i + 1}`} placeholder={t("agent.faq.answer")} maxLength={2000} value={r.a} onChange={(e) => set(i, { a: e.target.value })} />
        </div>
      ))}
      <Button type="button" variant="outline" className="w-fit" onClick={() => setRows((r) => [...r, blank])}>
        <PlusIcon /> {t("agent.faq.add")}
      </Button>
    </StepCard>
  )
}

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "")
    r.onerror = () => reject(new Error("Fichier illisible"))
    r.readAsDataURL(file)
  })

function DocumentsStep({ onDone }: { onDone: () => void }) {
  const data = useProfile()
  const router = useRouter()
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const org = Route.useSearch().org
  const [busy, setBusy] = useState(false)
  if (!data.access) return null
  const docs = data.documents
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    let ok = 0
    for (const f of Array.from(files)) {
      try {
        if (f.size > MAX_DOCUMENT_BYTES) throw new Error(t("agent.docs.tooBig", { name: f.name }))
        await uploadAgentDocument({ data: { org, name: f.name, mime: f.type || "application/octet-stream", base64: await toBase64(f) } })
        ok++
      } catch (e) {
        toast.error(`${f.name} : ${errorMessage(e)}`)
      }
    }
    if (ok) toast.ok(t("agent.docs.added", { n: ok }))
    if (input.current) input.current.value = ""
    await router.invalidate()
    setBusy(false)
  }
  return (
    <StepCard title={t("agent.docs.title")} hint={t("agent.docs.hint", { max: MAX_DOCUMENTS })} onSave={async () => onDone()} saveLabel={t("agent.continue")}>
      {data.demo ? (
        <p className="text-sm text-muted-foreground">{t("agent.docs.demo")}</p>
      ) : (
        <div className="grid gap-2">
          <input
            ref={input}
            id="agent-file"
            type="file"
            multiple
            accept={Object.keys(DOCUMENT_TYPES).join(",")}
            className="sr-only"
            onChange={(e) => void upload(e.target.files)}
            disabled={busy || docs.length >= MAX_DOCUMENTS}
          />
          <label
            htmlFor="agent-file"
            className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed p-6 text-center text-sm hover:bg-muted has-[:disabled]:cursor-not-allowed"
          >
            <UploadIcon className="size-6 text-muted-foreground" />
            <span className="font-medium">{busy ? t("agent.docs.uploading") : t("agent.docs.choose")}</span>
            <span className="text-xs text-muted-foreground">{t("agent.docs.formats")}</span>
          </label>
        </div>
      )}
      {docs.length > 0 && (
        <ul className="divide-y rounded-lg border" data-testid="agent-docs">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <div className="grid min-w-0 gap-0.5">
                <a href={`/api/agent/document/${d.id}`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 hover:underline">
                  {d.mime.startsWith("image/") ? <ImageIcon className="size-4 shrink-0" /> : <FileTextIcon className="size-4 shrink-0" />}
                  <span className="truncate">{d.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {DOCUMENT_TYPES[d.mime]} · {Math.max(1, Math.round(d.size / 1024))} Ko
                  </span>
                </a>
                <p className="flex flex-wrap items-center gap-x-2 pl-6 text-xs" data-testid="agent-doc-status">
                  {d.textLength < 0 ? (
                    <span className="text-muted-foreground">{t("agent.docs.reading")}</span>
                  ) : d.textLength === 0 ? (
                    <span className="text-amber-700 dark:text-amber-300">{t("agent.docs.unreadable")}</span>
                  ) : d.ocr ? (
                    <span className="text-amber-700 dark:text-amber-300">{t("agent.docs.ocr")}</span>
                  ) : (
                    <span className="text-green-700 dark:text-green-400">{t("agent.docs.read", { n: d.textLength.toLocaleString("fr-FR") })}</span>
                  )}
                  {d.textLength > 0 && (
                    <a href={`/api/agent/document/${d.id}?texte=1`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
                      {t("agent.docs.viewText")}
                    </a>
                  )}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`${t("agent.remove")} ${d.name}`}
                onClick={async () => {
                  try {
                    await deleteAgentDocument({ data: { id: d.id, org } })
                    toast.ok(t("agent.docs.deleted"))
                    await router.invalidate()
                  } catch (e) {
                    toast.error(errorMessage(e))
                  }
                }}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </StepCard>
  )
}

function SummaryStep() {
  const data = useProfile()
  const router = useRouter()
  const { t } = useI18n()
  const [text, setText] = useState(data.access ? (data.profile.summary ?? "") : "")
  const org = Route.useSearch().org
  const [busy, setBusy] = useState(false)
  if (!data.access) return null
  const draft = async () => {
    setBusy(true)
    try {
      const r = await draftAgentSummary({ data: { org } })
      setText(r.summary)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <StepCard
      title={t("agent.summary.title")}
      hint={t("agent.summary.hint")}
      saveLabel={t("agent.summary.validate")}
      onSave={async () => {
        await saveAgentSummary({ data: { summary: text, org } })
        toast.ok(t("agent.summary.validated"))
        await router.invalidate()
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => void draft()} disabled={busy} data-testid="agent-draft">
          <SparklesIcon /> {text ? t("agent.summary.redraft") : t("agent.summary.draft")}
        </Button>
        {data.validatedAt && (
          <span className="text-xs text-emerald-700 dark:text-emerald-300" data-testid="agent-validated">
            {t("agent.summary.validatedOn", { date: formatDate(new Date(data.validatedAt).toISOString().slice(0, 10)) })}
          </span>
        )}
      </div>
      <Field label={t("agent.summary.label")} htmlFor="agent-summary">
        <Textarea id="agent-summary" rows={16} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("agent.summary.placeholder")} />
      </Field>
    </StepCard>
  )
}
