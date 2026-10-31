import { Link, createFileRoute } from "@tanstack/react-router"
import { PageHeader, Pill, STAGE_TONE } from "@/components/crm/kit"
import { dayBounds, formatDateTime, formatMoney } from "@/lib/format"
import { getDashboard } from "@/server/dashboard"

export const Route = createFileRoute("/_app/dashboard")({
  loader: () => {
    const { dayEnd, monthStart } = dayBounds()
    return getDashboard({ data: { dayEnd, monthStart } })
  },
  component: DashboardPage,
})

function Kpi({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums" data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function DashboardPage() {
  const d = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const maxTotal = Math.max(1, ...d.byStage.map((s) => s.total))
  const empty = d.contacts === 0 && d.companies === 0 && d.byStage.every((s) => s.count === 0) && d.openActivities === 0

  return (
    <div className="grid gap-6">
      <PageHeader title={`Bonjour ${session.name.split(" ")[0]}`} description="Vue d'ensemble de votre activité commerciale" />

      {empty && (
        <div className="rounded-xl border border-dashed p-6 text-sm">
          <p className="font-medium">Votre CRM est prêt.</p>
          <p className="mt-1 text-muted-foreground">
            Commencez par ajouter une <Link to="/companies" className="underline">entreprise</Link>, un{" "}
            <Link to="/contacts" className="underline">contact</Link>, puis créez votre première{" "}
            <Link to="/deals" className="underline">opportunité</Link>.
          </p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi testId="kpi-contacts" label="Contacts" value={String(d.contacts)} hint={`${d.companies} entreprise${d.companies > 1 ? "s" : ""}`} />
        <Kpi testId="kpi-open-deals" label="Opportunités ouvertes" value={String(d.openDeals)} hint={`Pondéré : ${formatMoney(d.weightedValue)}`} />
        <Kpi testId="kpi-pipeline" label="Valeur du pipeline" value={formatMoney(d.pipelineValue)} />
        <Kpi
          testId="kpi-won"
          label="Chiffre d'affaires gagné"
          value={formatMoney(d.wonValue)}
          hint={`${formatMoney(d.wonThisMonth)} ce mois-ci${d.winRate !== null ? ` · ${d.winRate}% de réussite` : ""}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 font-medium">Pipeline par étape</h2>
          {d.byStage.every((s) => s.count === 0) ? (
            <p className="text-sm text-muted-foreground">Pas encore de données.</p>
          ) : (
            <ul className="grid gap-3">
              {d.byStage.map((s) => (
                <li key={s.stage} className="grid gap-1">
                  <div className="flex items-center justify-between text-sm">
                    <Pill tone={STAGE_TONE[s.stage]}>{s.stage}</Pill>
                    <span className="text-muted-foreground tabular-nums">
                      {s.count} · {formatMoney(s.total)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(s.total / maxTotal) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-medium">Activités à venir</h2>
            <span className="text-xs text-muted-foreground" data-testid="kpi-activities">
              {d.openActivities} à faire{d.lateActivities > 0 ? ` · ${d.lateActivities} en retard` : ""}
            </span>
          </div>
          {d.upcoming.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune activité à faire.</p>
          ) : (
            <ul className="divide-y">
              {d.upcoming.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="truncate font-medium">{a.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {a.type} · {a.dueDate ? formatDateTime(a.dueDate) : "Sans échéance"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-3 font-medium">Dernières opportunités</h2>
        {d.recentDeals.length === 0 ? (
          <p className="text-sm text-muted-foreground">Pas encore de données.</p>
        ) : (
          <ul className="divide-y">
            {d.recentDeals.map((deal) => (
              <li key={deal.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{deal.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{deal.companyName ?? "Sans entreprise"}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums">{formatMoney(deal.amount)}</span>
                  <Pill tone={STAGE_TONE[deal.stage]}>{deal.stage}</Pill>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
