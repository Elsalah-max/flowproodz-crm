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
import { useI18n } from "@/i18n"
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
  const { t, tv } = useI18n()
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
      form.id ? t("actSheet.saved") : t("actSheet.created"),
    )
    if (ok) onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{form.id ? t("actSheet.edit") : t("actSheet.new")}</SheetTitle>
            <SheetDescription>{t("actSheet.hint")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label={t("actSheet.type")} htmlFor="a-type">
              <SelectNative
                id="a-type"
                value={form.type}
                onChange={(v) => setForm({ ...form, type: v })}
                options={ACTIVITY_TYPES.map((v) => ({ value: v, label: tv("actType", v) }))}
              />
            </Field>
            <Field label={t("actSheet.title")} htmlFor="a-title">
              <Input id="a-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label={t("actSheet.due")} htmlFor="a-due">
              <Input id="a-due" type="datetime-local" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </Field>
            <Field label={t("actSheet.description")} htmlFor="a-desc">
              <Textarea id="a-desc" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label={t("actSheet.contact")} htmlFor="a-contact">
              <SelectNative
                id="a-contact"
                value={form.contactId}
                onChange={(v) => setForm({ ...form, contactId: v })}
                placeholder={t("kit.none")}
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label={t("actSheet.company")} htmlFor="a-company">
              <SelectNative
                id="a-company"
                value={form.companyId}
                onChange={(v) => setForm({ ...form, companyId: v })}
                placeholder={t("kit.noneF")}
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label={t("actSheet.deal")} htmlFor="a-deal">
              <SelectNative
                id="a-deal"
                value={form.dealId}
                onChange={(v) => setForm({ ...form, dealId: v })}
                placeholder={t("kit.noneF")}
                options={deals.map((d) => ({ value: d.id, label: d.name }))}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("kit.saving") : form.id ? t("common.save") : t("actSheet.create")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
