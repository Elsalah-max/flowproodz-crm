import { useEffect, useState } from "react"
import type { FormEvent } from "react"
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
import { Field, SelectNative, useAction } from "@/components/crm/kit"
import { toLocalInput } from "@/lib/format"
import { ACTIVITY_TYPES, saveActivity } from "@/server/activities"
import type { ActivityRow } from "@/server/activities"

export type ActivityDraft = {
  id?: string
  type: string
  title: string
  description: string
  dueDate: string
  contactId: string
  companyId: string
  dealId: string
}

export const EMPTY_ACTIVITY: ActivityDraft = {
  type: "Tâche",
  title: "",
  description: "",
  dueDate: "",
  contactId: "",
  companyId: "",
  dealId: "",
}

export const activityDraft = (a: ActivityRow): ActivityDraft => ({
  id: a.id,
  type: a.type,
  title: a.title,
  description: a.description ?? "",
  dueDate: toLocalInput(a.dueDate),
  contactId: a.contactId ?? "",
  companyId: a.companyId ?? "",
  dealId: a.dealId ?? "",
})

export function ActivitySheet({
  open,
  onOpenChange,
  initial,
  contacts,
  companies,
  deals,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: ActivityDraft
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
