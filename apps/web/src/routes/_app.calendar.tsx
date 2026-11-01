import { useEffect, useState } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, RotateCcwIcon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet"
import { CalendarCard } from "@/components/integrations/integrations"
import { EmptyState, PageHeader, Pill, useAction } from "@/components/crm/kit"
import { ActivitySheet, EMPTY_ACTIVITY, activityDraft } from "@/components/crm/activity-sheet"
import type { ActivityDraft } from "@/components/crm/activity-sheet"
import { formatDateTime, fullName } from "@/lib/format"
import { listActivities, setActivityDone } from "@/server/activities"
import type { ActivityRow } from "@/server/activities"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { listDeals } from "@/server/deals"
import { getIntegrations } from "@/server/integrations"

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]

const currentMonth = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}
const shiftMonth = (mois: string, delta: number) => {
  const [y, m] = mois.split("-").map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** Calendrier = les activités datées (tâches, appels, rendez-vous) affichées par mois. */
export const Route = createFileRoute("/_app/calendar")({
  validateSearch: z.object({ mois: z.string().regex(MONTH).optional() }),
  loaderDeps: ({ search }) => ({ mois: search.mois }),
  loader: async ({ deps }) => {
    const [y, m] = (deps.mois ?? currentMonth()).split("-").map(Number)
    // Marge d'une semaine de chaque côté : couvre la grille affichée et tous les fuseaux horaires.
    const start = new Date(Date.UTC(y, m - 1, 1) - 7 * 86_400_000).toISOString()
    const end = new Date(Date.UTC(y, m, 1) + 7 * 86_400_000).toISOString()
    const [activities, contacts, companies, deals, integrations] = await Promise.all([
      listActivities({ data: { view: "range", dayStart: start, dayEnd: end } }),
      listContacts({}),
      listCompanies({}),
      listDeals({}),
      getIntegrations(),
    ])
    return {
      integrations,
      activities,
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c) })),
      companies: companies.map((c) => ({ id: c.id, name: c.name })),
      deals: deals.map((d) => ({ id: d.id, name: d.name })),
    }
  },
  component: CalendarPage,
})

function CalendarPage() {
  const { activities, contacts, companies, deals, integrations } = Route.useLoaderData()
  const [sync, setSync] = useState(false)
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [sheet, setSheet] = useState<{ open: boolean; draft: ActivityDraft }>({ open: false, draft: EMPTY_ACTIVITY })
  const { run, busy } = useAction()
  // La grille dépend du fuseau horaire du navigateur : rendue côté client uniquement.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const mois = search.mois ?? currentMonth()
  const [year, month] = mois.split("-").map(Number)
  const first = new Date(year, month - 1, 1)
  const title = first.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })
  const gridStart = new Date(year, month - 1, 1 - ((first.getDay() + 6) % 7))
  const days = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i))
  const weeks = days[35].getMonth() === month - 1 ? 6 : 5

  const byDay = new Map<string, ActivityRow[]>()
  for (const a of activities) {
    if (!a.dueDate) continue
    const k = dayKey(new Date(a.dueDate))
    byDay.set(k, [...(byDay.get(k) ?? []), a])
  }
  const inMonth = activities.filter((a) => a.dueDate && new Date(a.dueDate).getMonth() === month - 1 && new Date(a.dueDate).getFullYear() === year)
  const today = dayKey(new Date())

  const createOn = (d: Date) =>
    setSheet({ open: true, draft: { ...EMPTY_ACTIVITY, type: "Rendez-vous", dueDate: `${dayKey(d)}T09:00` } })
  const go = (m: string | undefined) => void navigate({ search: { mois: m } })

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Calendrier"
        description="Vos tâches, appels et rendez-vous datés"
        actions={
          <>
            <Button variant="outline" onClick={() => setSync(true)}>
              Synchroniser avec mon agenda
            </Button>
            <Button onClick={() => createOn(new Date())}>
              <PlusIcon /> Nouveau rendez-vous
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon-sm" aria-label="Mois précédent" onClick={() => go(shiftMonth(mois, -1))}>
          <ChevronLeftIcon />
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="Mois suivant" onClick={() => go(shiftMonth(mois, 1))}>
          <ChevronRightIcon />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => go(undefined)}>
          Aujourd'hui
        </Button>
        <h2 className="text-lg font-semibold capitalize" aria-live="polite">
          {title}
        </h2>
      </div>

      {mounted ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-medium text-muted-foreground">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.slice(0, weeks * 7).map((d) => {
              const k = dayKey(d)
              const list = byDay.get(k) ?? []
              const other = d.getMonth() !== month - 1
              return (
                <div key={k} className={`min-h-24 border-r border-b p-1 last:border-r-0 ${other ? "bg-muted/20" : ""}`}>
                  <button
                    type="button"
                    aria-label={`Ajouter le ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`}
                    title="Ajouter une activité ce jour"
                    onClick={() => createOn(d)}
                    className={`mb-1 flex size-6 items-center justify-center rounded-full text-xs hover:bg-muted ${
                      k === today ? "bg-primary font-semibold text-primary-foreground hover:bg-primary/90" : other ? "text-muted-foreground" : ""
                    }`}
                  >
                    {d.getDate()}
                  </button>
                  <div className="grid gap-0.5">
                    {list.slice(0, 3).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSheet({ open: true, draft: activityDraft(a) })}
                        className={`truncate rounded px-1 py-0.5 text-left text-xs ${
                          a.done ? "text-muted-foreground line-through" : "bg-primary/10 text-primary hover:bg-primary/20"
                        }`}
                      >
                        {new Date(a.dueDate!).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} {a.title}
                      </button>
                    ))}
                    {list.length > 3 && <span className="px-1 text-xs text-muted-foreground">+{list.length - 3} autres</span>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="min-h-96 rounded-xl border bg-card" />
      )}

      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">Ce mois-ci</h3>
        {inMonth.length === 0 ? (
          <EmptyState title="Rien de prévu ce mois-ci" hint="Cliquez sur un jour du calendrier pour ajouter un rendez-vous." />
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {inMonth.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                <span className="w-36 text-xs text-muted-foreground">{formatDateTime(a.dueDate)}</span>
                <button
                  type="button"
                  className={`min-w-0 flex-1 truncate text-left hover:underline ${a.done ? "text-muted-foreground line-through" : "font-medium"}`}
                  onClick={() => setSheet({ open: true, draft: activityDraft(a) })}
                >
                  {a.title}
                  {a.contactName && <span className="font-normal text-muted-foreground"> · {a.contactName}</span>}
                </button>
                <Pill tone="neutral">{a.type}</Pill>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={a.done ? `Rouvrir ${a.title}` : `Terminer ${a.title}`}
                  onClick={() => run(() => setActivityDone({ data: { id: a.id, done: !a.done } }), a.done ? "Activité rouverte" : "Activité terminée")}
                >
                  {a.done ? <RotateCcwIcon /> : <CheckIcon />}
                  {a.done ? "Rouvrir" : "Terminer"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet open={sync} onOpenChange={setSync}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Synchroniser avec mon agenda</SheetTitle>
            <SheetDescription>Vos activités datées apparaissent dans Google Agenda, Outlook ou l'agenda de votre téléphone.</SheetDescription>
          </SheetHeader>
          <div className="px-4">
            <CalendarCard data={integrations} />
          </div>
        </SheetContent>
      </Sheet>
      <ActivitySheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        initial={sheet.draft}
        contacts={contacts}
        companies={companies}
        deals={deals}
      />
    </div>
  )
}
