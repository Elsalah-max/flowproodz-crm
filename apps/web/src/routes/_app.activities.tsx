import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { CheckIcon, PencilIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Textarea } from "@workspace/ui/components/textarea"
import { ConfirmDialog, EmptyState, Field, PageHeader, Pill, SelectNative, useAction } from "@/components/crm/kit"
import { dayBounds, formatDateTime, fullName, toLocalInput } from "@/lib/format"
import {
  ACTIVITY_TYPES,
  ACTIVITY_VIEWS,
  deleteActivity,
  listActivities,
  saveActivity,
  setActivityDone
  
} from "@/server/activities"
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

type Draft = {
  id?: string
  type: string
  title: string
  description: string
  dueDate: string
  contactId: string
  companyId: string
  dealId: string
}

const EMPTY: Draft = { type: "Tâche", title: "", description: "", dueDate: "", contactId: "", companyId: "", dealId: "" }

function ActivitiesPage() {
  const { activities, contacts, companies, deals } = Route.useLoaderData()
  const search = Route.useSearch()
  const view = search.vue ?? "todo"
  const navigate = useNavigate({ from: Route.fullPath })
  const [sheet, setSheet] = useState<{ open: boolean; draft: Draft }>({ open: false, draft: EMPTY })
  const [toDelete, setToDelete] = useState<ActivityRow | null>(null)
  const { run, busy } = useAction()

  const edit = (a: ActivityRow) =>
    setSheet({
      open: true,
      draft: {
        id: a.id,
        type: a.type,
        title: a.title,
        description: a.description ?? "",
        dueDate: toLocalInput(a.dueDate),
        contactId: a.contactId ?? "",
        companyId: a.companyId ?? "",
        dealId: a.dealId ?? "",
      },
    })

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Activités"
        description="Tâches, appels, rendez-vous et notes"
        actions={
          <Button onClick={() => setSheet({ open: true, draft: EMPTY })}>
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

function ActivitySheet({
  open,
  onOpenChange,
  initial,
  contacts,
  companies,
  deals,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: Draft
  contacts: { id: string; name: string }[]
  companies: { id: string; name: string }[]
  deals: { id: string; name: string }[]
}) {
  const [form, setForm] = useState(initial)
  const { run, busy } = useAction()
  useEffect(() => {
    if (open) setForm(initial)
  }, [open, initial])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(
      () =>
        saveActivity({
          data: {
            id: form.id,
            type: form.type as (typeof ACTIVITY_TYPES)[number],
            title: form.title,
            description: form.description,
            dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : null,
            contactId: form.contactId || null,
            companyId: form.companyId || null,
            dealId: form.dealId || null,
          },
        }),
      form.id ? "Activité enregistrée" : "Activité créée",
    )
    if (ok) onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{form.id ? "Modifier l'activité" : "Nouvelle activité"}</SheetTitle>
            <SheetDescription>Seul le titre est obligatoire.</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label="Type" htmlFor="a-type">
              <SelectNative
                id="a-type"
                value={form.type}
                onChange={(v) => setForm({ ...form, type: v })}
                options={ACTIVITY_TYPES.map((t) => ({ value: t, label: t }))}
              />
            </Field>
            <Field label="Titre *" htmlFor="a-title">
              <Input id="a-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label="Échéance" htmlFor="a-due">
              <Input id="a-due" type="datetime-local" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </Field>
            <Field label="Description" htmlFor="a-desc">
              <Textarea id="a-desc" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label="Contact" htmlFor="a-contact">
              <SelectNative
                id="a-contact"
                value={form.contactId}
                onChange={(v) => setForm({ ...form, contactId: v })}
                placeholder="Aucun"
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label="Entreprise" htmlFor="a-company">
              <SelectNative
                id="a-company"
                value={form.companyId}
                onChange={(v) => setForm({ ...form, companyId: v })}
                placeholder="Aucune"
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label="Opportunité" htmlFor="a-deal">
              <SelectNative
                id="a-deal"
                value={form.dealId}
                onChange={(v) => setForm({ ...form, dealId: v })}
                placeholder="Aucune"
                options={deals.map((d) => ({ value: d.id, label: d.name }))}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Enregistrement…" : form.id ? "Enregistrer" : "Créer l'activité"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
