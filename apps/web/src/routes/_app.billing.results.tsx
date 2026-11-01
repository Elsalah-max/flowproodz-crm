import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { z } from "zod"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { EmptyState, PageHeader } from "@/components/crm/kit"
import { formatMoneyExact } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { getResults } from "@/server/expenses"

const thisYear = () => Number(localToday().slice(0, 4))

/** Résultats = encaissé (paiements reçus) − dépenses, mois par mois, comparé à l'année précédente. */
export const Route = createFileRoute("/_app/billing/results")({
  validateSearch: z.object({ annee: z.number().int().min(2000).max(2100).optional() }),
  loaderDeps: ({ search }) => ({ annee: search.annee }),
  loader: async ({ deps, context }) => {
    if (context.session.role !== "owner") return null
    const year = deps.annee ?? thisYear()
    const upTo = year === thisYear() ? Number(localToday().slice(5, 7)) : 12
    return getResults({ data: { year, upTo } })
  },
  component: ResultsPage,
})

const pct = (now: number, before: number) => (before === 0 ? null : Math.round(((now - before) / Math.abs(before)) * 100))

function Evolution({ now, before, inverse = false }: { now: number; before: number; inverse?: boolean }) {
  const p = pct(now, before)
  if (p === null) return <span className="text-xs text-muted-foreground">pas de comparaison</span>
  const good = inverse ? p <= 0 : p >= 0
  return (
    <span className={`text-xs font-medium ${good ? "text-emerald-600" : "text-destructive"}`}>
      {p > 0 ? "+" : ""}
      {p} % vs N-1
    </span>
  )
}

function Kpi({ label, value, testId, children }: { label: string; value: string; testId: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums" data-testid={testId}>
        {value}
      </p>
      <div className="mt-0.5">{children}</div>
    </div>
  )
}

function ResultsPage() {
  const data = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const navigate = useNavigate({ from: Route.fullPath })

  if (data === null) {
    return (
      <EmptyState
        title="Réservé au propriétaire de l'espace"
        hint="Les dépenses et les résultats (salaires, bénéfice) ne sont visibles que par le propriétaire."
      />
    )
  }

  const cur = session.currency
  const money = (v: number) => formatMoneyExact(v, cur)
  const { year, upTo, months, categories } = data
  const period = months.slice(0, upTo)
  const total = (k: "collected" | "spent" | "prevCollected" | "prevSpent") => period.reduce((n, m) => n + m[k], 0)
  const collected = total("collected")
  const spent = total("spent")
  const profit = collected - spent
  const prevCollected = total("prevCollected")
  const prevSpent = total("prevSpent")
  const prevProfit = prevCollected - prevSpent
  const margin = collected > 0 ? Math.round((profit / collected) * 100) : null
  const monthName = (m: string, style: "long" | "short" = "long") =>
    new Date(`${m}-01T12:00:00`).toLocaleDateString("fr-FR", { month: style })
  const label = upTo < 12 ? `de janvier à ${monthName(months[upTo - 1].month)} ${year}` : `en ${year}`
  const active = period.filter((m) => m.collected > 0 || m.spent > 0)
  const best = active.length ? active.reduce((a, b) => (b.profit > a.profit ? b : a)) : null
  const top = categories[0]
  const hasData = collected > 0 || spent > 0 || prevCollected > 0 || prevSpent > 0

  // Phrase de synthèse, calculée uniquement à partir des chiffres.
  const sentences: string[] = []
  if (collected > 0 || spent > 0) {
    sentences.push(
      `${label.charAt(0).toUpperCase()}${label.slice(1)}, vous avez encaissé ${money(collected)} et dépensé ${money(spent)} : ${
        profit >= 0 ? `bénéfice de ${money(profit)}` : `perte de ${money(-profit)}`
      }${margin !== null ? ` (marge ${margin} %)` : ""}.`,
    )
    const p = pct(profit, prevProfit)
    if (p !== null) sentences.push(`Par rapport à la même période de ${year - 1}, le bénéfice est ${p >= 0 ? "en hausse" : "en baisse"} de ${Math.abs(p)} %.`)
    if (best && best.profit > 0) sentences.push(`Meilleur mois : ${monthName(best.month)} (${money(best.profit)}).`)
    if (top && spent > 0) sentences.push(`Premier poste de dépense : ${top.category} (${Math.round((top.amount / spent) * 100)} % des dépenses).`)
  }

  const chart = months.map((m) => ({ ...m, label: monthName(m.month, "short") }))
  const go = (y: number) => void navigate({ search: { annee: y === thisYear() ? undefined : y } })

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Résultats"
        description="Encaissé − dépenses = bénéfice, comparé à l'année précédente"
        actions={
          <Link to="/billing/expenses" className={buttonVariants({ variant: "outline" })}>
            Gérer les dépenses
          </Link>
        }
      />

      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon-sm" aria-label="Année précédente" onClick={() => go(year - 1)}>
          <ChevronLeftIcon />
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="Année suivante" disabled={year >= thisYear()} onClick={() => go(year + 1)}>
          <ChevronRightIcon />
        </Button>
        <h2 className="text-lg font-semibold">{year}</h2>
        {upTo < 12 && <span className="text-sm text-muted-foreground">(janvier → {monthName(months[upTo - 1].month)}, comparé à la même période de {year - 1})</span>}
      </div>

      {!hasData ? (
        <EmptyState
          title={`Aucun chiffre pour ${year}`}
          hint="Les paiements reçus sur vos factures et les dépenses enregistrées apparaîtront ici."
          action={
            <Link to="/billing/expenses" className={buttonVariants()}>
              Ajouter une dépense
            </Link>
          }
        />
      ) : (
        <>
          {sentences.length > 0 && (
            <p className="rounded-xl border bg-card p-4 text-sm leading-relaxed" data-testid="results-summary">
              {sentences.join(" ")}
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi testId="res-collected" label="Encaissé" value={money(collected)}>
              <Evolution now={collected} before={prevCollected} />
            </Kpi>
            <Kpi testId="res-spent" label="Dépenses" value={money(spent)}>
              <Evolution now={spent} before={prevSpent} inverse />
            </Kpi>
            <Kpi testId="res-profit" label="Bénéfice" value={money(profit)}>
              <Evolution now={profit} before={prevProfit} />
            </Kpi>
            <Kpi testId="res-margin" label="Marge" value={margin === null ? "—" : `${margin} %`}>
              <span className="text-xs text-muted-foreground">bénéfice ÷ encaissé</span>
            </Kpi>
          </div>

          <section className="rounded-xl border bg-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-medium">Mois par mois</h3>
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-primary" />
                  Encaissé
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[#17212B] dark:bg-[#F6F4F1]" />
                  Dépenses
                </span>
              </div>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis tickLine={false} axisLine={false} fontSize={12} width={70} />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Bar dataKey="collected" name="Encaissé" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="spent" name="Dépenses" fill="#17212B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mois</TableHead>
                    <TableHead className="text-right">Encaissé</TableHead>
                    <TableHead className="text-right">Dépenses</TableHead>
                    <TableHead className="text-right">Bénéfice</TableHead>
                    <TableHead className="text-right">Bénéfice {year - 1}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {months.map((m) => (
                    <TableRow key={m.month}>
                      <TableCell className="capitalize">{monthName(m.month)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(m.collected)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(m.spent)}</TableCell>
                      <TableCell className={`text-right font-medium tabular-nums ${m.profit < 0 ? "text-destructive" : ""}`}>{money(m.profit)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{money(m.prevProfit)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>

          <section className="rounded-xl border bg-card p-5">
            <h3 className="mb-3 font-medium">Dépenses par catégorie</h3>
            {categories.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune dépense enregistrée sur la période.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Catégorie</TableHead>
                    <TableHead className="text-right">{year}</TableHead>
                    <TableHead className="text-right">{year - 1}</TableHead>
                    <TableHead className="text-right">Évolution</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {categories.map((c) => (
                    <TableRow key={c.category}>
                      <TableCell>{c.category}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(c.amount)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{money(c.previous)}</TableCell>
                      <TableCell className="text-right">
                        <Evolution now={c.amount} before={c.previous} inverse />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        </>
      )}
    </div>
  )
}
