import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet"
import { Textarea } from "@workspace/ui/components/textarea"
import { Field, SelectNative, useAction } from "@/components/crm/kit"
import { useI18n } from "@/i18n"
import { CLIENT_CAMPAIGN_STATUSES, saveContactCampaign } from "@/server/clients"

export type CampaignDraft = {
  id?: string
  contactId: string
  name: string
  platform: string
  budget: string
  startDate: string
  endDate: string
  status: string
  results: string
  link: string
}

export const emptyCampaign = (contactId: string): CampaignDraft => ({
  contactId,
  name: "",
  platform: "",
  budget: "",
  startDate: "",
  endDate: "",
  status: "en_cours",
  results: "",
  link: "",
})

export function ClientCampaignSheet({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: CampaignDraft
  onSaved: () => void
}) {
  const { t, tv } = useI18n()
  const [form, setForm] = useState(initial)
  const { run, busy } = useAction()

  useEffect(() => {
    if (open) setForm(initial)
  }, [open, initial])

  const set = (key: keyof CampaignDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(
      () =>
        saveContactCampaign({
          data: {
            id: form.id,
            contactId: form.contactId,
            name: form.name,
            platform: form.platform,
            budget: form.budget,
            startDate: form.startDate,
            endDate: form.endDate,
            status: form.status as (typeof CLIENT_CAMPAIGN_STATUSES)[number],
            results: form.results,
            link: form.link,
          },
        }),
      form.id ? t("clCamp.saved") : t("clCamp.created"),
    )
    if (ok) {
      onOpenChange(false)
      onSaved()
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{form.id ? t("clCamp.edit") : t("clCamp.new")}</SheetTitle>
            <SheetDescription>{t("clCamp.hint")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label={t("clCamp.name")} htmlFor="cc-name">
              <Input id="cc-name" required maxLength={150} value={form.name} onChange={set("name")} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("clCamp.platform")} htmlFor="cc-platform">
                <Input id="cc-platform" maxLength={60} placeholder={t("clCamp.platformPh")} value={form.platform} onChange={set("platform")} />
              </Field>
              <Field label={t("clCamp.budget")} htmlFor="cc-budget">
                <Input id="cc-budget" type="number" min={0} step="0.01" value={form.budget} onChange={set("budget")} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("clCamp.start")} htmlFor="cc-start">
                <Input id="cc-start" type="date" value={form.startDate} onChange={set("startDate")} />
              </Field>
              <Field label={t("clCamp.end")} htmlFor="cc-end">
                <Input id="cc-end" type="date" value={form.endDate} onChange={set("endDate")} />
              </Field>
            </div>
            <Field label={t("clCamp.status")} htmlFor="cc-status">
              <SelectNative
                id="cc-status"
                value={form.status}
                onChange={(v) => setForm((f) => ({ ...f, status: v }))}
                options={CLIENT_CAMPAIGN_STATUSES.map((value) => ({ value, label: tv("campStatus", value) }))}
              />
            </Field>
            <Field label={t("clCamp.link")} htmlFor="cc-link">
              <Input id="cc-link" type="url" placeholder="https://…" maxLength={300} value={form.link} onChange={set("link")} />
            </Field>
            <Field label={t("clCamp.results")} htmlFor="cc-results">
              <Textarea id="cc-results" rows={4} maxLength={2000} placeholder={t("clCamp.resultsPh")} value={form.results} onChange={set("results")} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("kit.saving") : form.id ? t("common.save") : t("clCamp.create")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
