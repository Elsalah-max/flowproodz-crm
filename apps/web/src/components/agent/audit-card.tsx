import { CheckCircle2Icon, Loader2Icon, ShieldCheckIcon, XCircleIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { useI18n } from "@/i18n"
import { formatDate } from "@/lib/format"
import type { AuditState } from "@/server/agent-audit"

const VERDICT_STYLE: Record<string, string> = {
  ready: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  almost: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  fix: "bg-red-500/15 text-red-700 dark:text-red-300",
}

/** Audit de fiabilité : on rejoue des situations types de SON métier sur SA fiche, avec le vrai modèle, sans rien envoyer à un client. */
type VerdictKey = "ready" | "almost" | "fix"

export function AuditCard({ state, canRun, busy, onRun }: { state: AuditState | null; canRun: boolean; busy: boolean; onRun: () => void }) {
  const { t } = useI18n()
  const a = state?.latest ?? null
  const VERDICT_LABEL: Record<VerdictKey, string> = { ready: t("agaudit.verdict.ready"), almost: t("agaudit.verdict.almost"), fix: t("agaudit.verdict.fix") }
  const running = a?.status === "running"
  const done = a?.status === "done"
  const failedChecks = done ? a.details.flatMap((d) => d.checks.filter((c) => !c.ok).map((c) => ({ ...c, scenario: d.title }))) : []
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-5" data-testid="agent-audit">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheckIcon className="size-5 text-primary" /> {t("agaudit.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("agaudit.hint")}</p>
        </div>
        {canRun && (
          <Button type="button" variant="outline" disabled={busy || running} onClick={onRun} data-testid="audit-run">
            {busy || running ? <Loader2Icon className="animate-spin" /> : <ShieldCheckIcon />} {running ? t("agaudit.running") : a ? t("agaudit.rerun") : t("agaudit.run")}
          </Button>
        )}
      </div>

      {!a && <p className="text-sm text-muted-foreground">{t("agaudit.none")}</p>}
      {running && <p className="text-sm text-muted-foreground">{t("agaudit.runningHint")}</p>}
      {a?.status === "failed" && <p className="text-sm text-red-600 dark:text-red-400">{a.error ?? t("agaudit.failed")}</p>}

      {done && (
        <>
          <div className="flex flex-wrap items-center gap-3" data-testid="audit-result">
            <span className="text-3xl font-semibold tabular-nums">{a.score ?? 0} %</span>
            <span className={`rounded-full px-3 py-1 text-sm font-medium ${VERDICT_STYLE[a.verdict ?? "fix"]}`}>{VERDICT_LABEL[(a.verdict ?? "fix") as VerdictKey]}</span>
            <span className={`text-sm ${(a.critical ?? 0) > 0 ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground"}`}>{t("agaudit.critical", { n: a.critical ?? 0 })}</span>
            {a.finishedAt && <span className="text-xs text-muted-foreground">{t("agaudit.on", { date: formatDate(a.finishedAt) })}</span>}
          </div>
          {state?.stale && <p className="rounded-md bg-amber-500/10 p-2 text-sm text-amber-800 dark:text-amber-200">{t("agaudit.stale")}</p>}
          {state?.allowsAuto ? <p className="text-sm text-emerald-700 dark:text-emerald-300">{t("agaudit.allowsAuto")}</p> : <p className="text-sm text-muted-foreground">{t("agaudit.needsReady")}</p>}

          {failedChecks.length > 0 && (
            <div className="grid gap-2" data-testid="audit-failed">
              <p className="text-sm font-medium">{t("agaudit.toFix")}</p>
              <ul className="grid gap-2">
                {failedChecks.map((c, i) => (
                  <li key={i} className="rounded-lg border p-3 text-sm">
                    <p className="flex items-start gap-2 font-medium">
                      <XCircleIcon className={`mt-0.5 size-4 shrink-0 ${c.critical ? "text-red-600" : "text-amber-600"}`} />
                      <span>
                        {c.label}
                        {c.critical && <span className="ml-2 rounded bg-red-500/15 px-1.5 py-0.5 text-xs text-red-700 dark:text-red-300">{t("agaudit.criticalTag")}</span>}
                      </span>
                    </p>
                    <p className="ml-6 text-xs text-muted-foreground">{c.scenario}</p>
                    {c.advice && <p className="ml-6 mt-1">{c.advice}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {a.commercial && (
            <div className="grid gap-2 rounded-lg border p-3" data-testid="audit-commercial">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{t("agaudit.commercial.title")}</p>
                <span className="text-lg font-semibold tabular-nums">{a.commercial.score} %</span>
              </div>
              <p className="text-xs text-muted-foreground">{t("agaudit.commercial.hint")}</p>
              <ul className="grid gap-1 text-xs">
                {a.commercial.items.map((it) => (
                  <li key={it.key} className="flex items-start gap-1.5">
                    {it.pass ? <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-emerald-600" /> : <XCircleIcon className="mt-0.5 size-3.5 shrink-0 text-amber-600" />}
                    <span>
                      {it.label}
                      {it.why && <span className="text-muted-foreground"> — {it.why}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">{t("agaudit.showAll")}</summary>
            <div className="mt-2 grid gap-3">
              {a.details.map((d) => (
                <div key={d.id} className="rounded-lg border p-3">
                  <p className="font-medium">{d.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("agaudit.client")} : « {d.client} »
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-xs">
                    {t("agaudit.agent")} : {d.reply || (d.askOwner ? `(${t("agaudit.askedOwner")})` : "—")}
                  </p>
                  <ul className="mt-2 grid gap-0.5 text-xs">
                    {d.checks.map((c, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        {c.ok ? <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-emerald-600" /> : <XCircleIcon className="mt-0.5 size-3.5 shrink-0 text-red-600" />}
                        <span>{c.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  )
}
