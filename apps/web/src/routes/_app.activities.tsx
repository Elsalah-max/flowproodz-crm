import { useState } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { CheckIcon, PencilIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { ConfirmDialog, EmptyState, PageHeader, Pill, useAction } from "@/components/crm/kit"
import { ActivitySheet, EMPTY_ACTIVITY, activityDraft } from "@/components/crm/activity-sheet"
import type { ActivityDraft } from "@/components/crm/activity-sheet"
import { dayBounds, formatDateTime, fullName } from "@/lib/format"
import { ACTIVITY_VIEWS, deleteActivity, listActivities, setActivityDone } from "@/server/activities"
import type {ActivityRow} from "@/server/activities";
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { listDeals } from "@/server/deals"

const VIEW_LABELS: Record<(typeof ACTIVITY_VIEWS)[number], string> = {
  todo: "À faire",
  today: "Aujourd'hui",
  upcoming: "À venir",
  late: "En retard",
  done: "Terminées",
  all: "Toutes",
}

export const Route = createFileRoute("/_app/activities")({
  validateSearch: z.object({ vue: z.enum(ACTIVITY_VIEWS).optional() }),
  loaderDeps: ({ search }) => ({ vue: search.vue ?? "todo" }),
  loader: async ({ deps }) => {
    const bounds = dayBounds()
    const [activities, contacts, companies, deals] = await Promise.all([
      listActivities({ data: { view: deps.vue, dayStart: bounds.dayStart, dayEnd: bounds.dayEnd } }),
      listContacts({}),
      listCompanies({}),
      listDeals({}),
    ])
    return {
      activities,
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c) })),
      companies: companies.map((c) => ({ id: c.id, name: c.name })),
      deals: deals.map((d) => ({ id: d.id, name: d.name })),
    }
  },
  component: ActivitiesPage,
})

function ActivitiesPage() {
  const { activities, contacts, companies, deals } = Route.useLoaderData()
  const search = Route.useSearch()
  const view = search.vue ?? "todo"
  const navigate = useNavigate({ from: Route.fullPath })
  const [sheet, setSheet] = useState<{ open: boolean; draft: ActivityDraft }>({ open: false, draft: EMPTY_ACTIVITY })
  const [toDelete, setToDelete] = useState<ActivityRow | null>(null)
  const { run, busy } = useAction()

  const edit = (a: ActivityRow) => setSheet({ open: true, draft: activityDraft(a) })

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Activités"
        description="Tâches, appels, rendez-vous et notes"
        actions={
          <Button onClick={() => setSheet({ open: true, draft: EMPTY_ACTIVITY })}>
            <PlusIcon /> Nouvelle activité
          </Button>
        }
      />

      <div role="tablist" aria-label="Filtrer les activités" className="flex flex-wrap gap-1">
        {ACTIVITY_VIEWS.map((v) => (
          <Button
            key={v}
            role="tab"
            aria-selected={view === v}
            variant={view === v ? "secondary" : "ghost"}
            size="sm"
            onClick={() => void navigate({ search: { vue: v } })}
          >
            {VIEW_LABELS[v]}
          </Button>
        ))}
      </div>

      {activities.length === 0 ? (
        <EmptyState title="Aucune activité ici" hint="Créez une tâche, un appel ou un rendez-vous pour ne rien oublier." />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {activities.map((a) => {
            const late = !a.done && a.dueDate !== null && new Date(a.dueDate) < new Date(dayBounds().dayStart)
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <Button
                  variant={a.done ? "outline" : "default"}
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    run(() => setActivityDone({ data: { id: a.id, done: !a.done } }), a.done ? "Activité rouverte" : "Activité terminée")
                  }
                >
                  {a.done ? (
                    <>
                      <RotateCcwIcon /> Rouvrir
                    </>
                  ) : (
                    <>
                      <CheckIcon /> Marquer terminée
                    </>
                  )}
                </Button>
                <div className="min-w-0 flex-1">
                  <p className={a.done ? "text-muted-foreground line-through" : "font-medium"}>{a.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[a.contactName, a.companyName, a.dealName].filter(Boolean).join(" · ") || "Aucune association"}
                  </p>
                </div>
                <Pill tone="neutral">{a.type}</Pill>
                <span className={`text-xs ${late ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                  {a.done ? `Terminée ${formatDateTime(a.completedAt)}` : a.dueDate ? formatDateTime(a.dueDate) : "Sans échéance"}
                </span>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${a.title}`} onClick={() => edit(a)}>
                    <PencilIcon />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Supprimer ${a.title}`} onClick={() => setToDelete(a)}>
                    <Trash2Icon />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <ActivitySheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        initial={sheet.draft}
        contacts={contacts}
        companies={companies}
        deals={deals}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title="Supprimer cette activité ?"
        description={toDelete ? `« ${toDelete.title} » sera définitivement supprimée.` : ""}
        confirmLabel="Supprimer"
        onConfirm={async () => {
          if (toDelete) await run(() => deleteActivity({ data: { id: toDelete.id } }), "Activité supprimée")
        }}
      />
    </div>
  )
}
