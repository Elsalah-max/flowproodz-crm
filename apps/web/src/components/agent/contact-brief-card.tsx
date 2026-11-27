import { useEffect, useState } from "react"
import { BrainIcon, PencilIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDate } from "@/lib/format"
import { clearContactBrief, getContactBrief, saveContactBrief } from "@/server/contact-brief-fns"

type KnownSource = "client" | "crm" | "deduit" | "proprietaire"
type KnownFact = { text: string; source: KnownSource }
type Brief = { wants: string; known: KnownFact[]; promises: { text: string; since: string; done: boolean }[]; pending: string[]; nextAction: string; editedByOwner: boolean; budget: string; timeline: string; decisionMaker: string }
type Temperature = "chaud" | "tiede" | "froid" | null
type State = { access: boolean; canEdit: boolean; brief: Brief | null; updatedAt: string | null; temperature: Temperature }

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean)

const TEMP_STYLE: Record<NonNullable<Temperature>, string> = {
  chaud: "bg-red-500/15 text-red-700 dark:text-red-400",
  tiede: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  froid: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
}

/** D'où vient un fait : dit par le client (fiable), connu du CRM (fiable), supposé par l'Agent (à vérifier), ou corrigé à la main. */
const SOURCE_STYLE: Record<KnownSource, string> = {
  client: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  crm: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  deduit: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  proprietaire: "bg-muted text-muted-foreground",
}

function TemperatureBadge({ t, temperature }: { t: (k: TKey) => string; temperature: Temperature }) {
  if (!temperature) return null
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TEMP_STYLE[temperature]}`} data-testid="ct-brief-temperature">
      {t(`brief.temp.${temperature}` as TKey)}
    </span>
  )
}

/** « Mémoire de l'Agent » : ce que l'Agent sait de ce contact (besoin, faits, promesses, validations en attente, prochaine action). Lisible par l'équipe, corrigeable par le propriétaire. */
export function ContactBriefCard({ contactId }: { contactId: string }) {
  const { t } = useI18n()
  const [st, setSt] = useState<State | null>(null)
  const [edit, setEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState({ wants: "", known: "", pending: "", nextAction: "", promises: [] as { text: string; done: boolean }[], budget: "", timeline: "", decisionMaker: "" as "" | "oui" | "non" })

  const load = async () => {
    try {
      setSt((await getContactBrief({ data: { contactId } })) as State)
    } catch {
      setSt(null)
    }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId])

  if (!st?.access || !st.brief) return null
  const b = st.brief
  const open = b.promises.filter((p) => !p.done)

  const startEdit = () => {
    setF({ wants: b.wants, known: b.known.map((k) => k.text).join("\n"), pending: b.pending.join("\n"), nextAction: b.nextAction, promises: b.promises.map((p) => ({ text: p.text, done: p.done })), budget: b.budget, timeline: b.timeline, decisionMaker: (b.decisionMaker as "" | "oui" | "non") || "" })
    setEdit(true)
  }
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      toast.ok(ok)
      setEdit(false)
      await load()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4" data-testid="ct-brief">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <BrainIcon className="size-4 text-primary" /> {t("brief.title")}
          <TemperatureBadge t={t} temperature={st.temperature} />
          {b.editedByOwner && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">{t("brief.edited")}</span>}
        </p>
        {st.canEdit && !edit && (
          <div className="flex gap-1">
            <Button variant="outline" size="sm" onClick={startEdit} data-testid="ct-brief-edit">
              <PencilIcon /> {t("brief.edit")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t("brief.confirmClear"))) void run(() => clearContactBrief({ data: { contactId } }), t("brief.cleared"))
              }}
            >
              <Trash2Icon /> {t("brief.clear")}
            </Button>
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t("brief.hint")}</p>

      {!edit ? (
        <dl className="grid gap-2 text-sm">
          {b.wants && <Row label={t("brief.wants")}>{b.wants}</Row>}
          {b.known.length > 0 && (
            <Row label={t("brief.known")}>
              <ul className="grid gap-0.5">
                {b.known.map((k, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-1.5">
                    <span>{k.text}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${SOURCE_STYLE[k.source]}`}>{t(`brief.source.${k.source}` as TKey)}</span>
                  </li>
                ))}
              </ul>
            </Row>
          )}
          {b.budget && <Row label={t("brief.budget")}>{b.budget}</Row>}
          {b.timeline && <Row label={t("brief.timeline")}>{b.timeline}</Row>}
          {b.decisionMaker && <Row label={t("brief.decisionMaker")}>{t(b.decisionMaker === "oui" ? "brief.decisionMaker.yes" : "brief.decisionMaker.no")}</Row>}
          {b.promises.length > 0 && (
            <Row label={t("brief.promises")}>
              <ul className="grid gap-0.5">
                {b.promises.map((p, i) => (
                  <li key={i} className={p.done ? "text-muted-foreground line-through" : ""}>
                    {p.done ? "✓" : "⏳"} {p.text} <span className="text-xs text-muted-foreground">({formatDate(p.since)})</span>
                  </li>
                ))}
              </ul>
            </Row>
          )}
          {b.pending.length > 0 && <Row label={t("brief.pending")}>{b.pending.join(" · ")}</Row>}
          {b.nextAction && <Row label={t("brief.next")}>{b.nextAction}</Row>}
          {open.length === 0 && b.promises.length === 0 && <p className="text-xs text-muted-foreground">{t("brief.noPromise")}</p>}
        </dl>
      ) : (
        <div className="grid gap-3">
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("brief.wants")}
            <Input value={f.wants} maxLength={400} onChange={(e) => setF({ ...f, wants: e.target.value })} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("brief.knownEdit")}
            <Textarea rows={3} value={f.known} onChange={(e) => setF({ ...f, known: e.target.value })} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t("brief.budget")}
              <Input value={f.budget} maxLength={80} placeholder={t("brief.budget.placeholder")} onChange={(e) => setF({ ...f, budget: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t("brief.timeline")}
              <Input value={f.timeline} maxLength={80} placeholder={t("brief.timeline.placeholder")} onChange={(e) => setF({ ...f, timeline: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              {t("brief.decisionMaker")}
              <select
                className="h-9 rounded-md border bg-background px-2 text-sm"
                value={f.decisionMaker}
                onChange={(e) => setF({ ...f, decisionMaker: e.target.value as "" | "oui" | "non" })}
              >
                <option value="">{t("brief.decisionMaker.unknown")}</option>
                <option value="oui">{t("brief.decisionMaker.yes")}</option>
                <option value="non">{t("brief.decisionMaker.no")}</option>
              </select>
            </label>
          </div>
          <div className="grid gap-1 text-xs text-muted-foreground">
            {t("brief.promises")}
            {f.promises.map((p, i) => (
              <div key={i} className="flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-[#FC5F00]" checked={p.done} onChange={(e) => setF({ ...f, promises: f.promises.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) })} aria-label={t("brief.done")} />
                <Input value={p.text} maxLength={180} onChange={(e) => setF({ ...f, promises: f.promises.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("brief.removePromise")} onClick={() => setF({ ...f, promises: f.promises.filter((_, j) => j !== i) })}>
                  <Trash2Icon />
                </Button>
              </div>
            ))}
          </div>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("brief.pendingEdit")}
            <Textarea rows={2} value={f.pending} onChange={(e) => setF({ ...f, pending: e.target.value })} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t("brief.next")}
            <Input value={f.nextAction} maxLength={300} onChange={(e) => setF({ ...f, nextAction: e.target.value })} />
          </label>
          <div className="flex gap-2">
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  () => saveContactBrief({ data: { contactId, wants: f.wants, known: lines(f.known), pending: lines(f.pending), nextAction: f.nextAction, promises: f.promises.filter((p) => p.text.trim()), budget: f.budget, timeline: f.timeline, decisionMaker: f.decisionMaker } }),
                  t("brief.saved"),
                )
              }
              data-testid="ct-brief-save"
            >
              {t("brief.save")}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setEdit(false)}>
              {t("brief.cancel")}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[170px_1fr]">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
