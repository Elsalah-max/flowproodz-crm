import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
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
import { Field, SelectNative, useAction } from "@/components/crm/kit"
import { saveCompany } from "@/server/companies"
import { SECTORS, SECTOR_LABELS } from "@/lib/agent-profile"
import { useI18n } from "@/i18n"

export type CompanyDraft = {
  id?: string
  name: string
  website: string
  email: string
  phone: string
  address: string
  sector: string
}

export const EMPTY_COMPANY: CompanyDraft = { name: "", website: "", email: "", phone: "", address: "", sector: "" }

export function CompanySheet({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: CompanyDraft
  onSaved?: (id: string) => void
}) {
  const { t, lang } = useI18n()
  const [form, setForm] = useState(initial)
  const { run, busy } = useAction()

  useEffect(() => {
    if (open) setForm(initial)
  }, [open, initial])

  const set = (key: keyof CompanyDraft) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    let savedId = ""
    const ok = await run(
      async () => {
        const res = await saveCompany({ data: { ...form } })
        savedId = res.id
      },
      form.id ? t("coSheet.saved") : t("coSheet.created"),
    )
    if (ok) {
      onOpenChange(false)
      onSaved?.(savedId)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{form.id ? t("coSheet.edit") : t("coSheet.new")}</SheetTitle>
            <SheetDescription>{t("coSheet.hint")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label={t("coSheet.name")} htmlFor="co-name">
              <Input id="co-name" required value={form.name} onChange={set("name")} />
            </Field>
            <Field label={t("coSheet.website")} htmlFor="co-web">
              <Input id="co-web" value={form.website} onChange={set("website")} placeholder={t("coSheet.websitePh")} />
            </Field>
            <Field label={t("coSheet.email")} htmlFor="co-email">
              <Input id="co-email" type="email" value={form.email} onChange={set("email")} />
            </Field>
            <Field label={t("coSheet.phone")} htmlFor="co-phone">
              <Input id="co-phone" type="tel" value={form.phone} onChange={set("phone")} />
            </Field>
            <Field label={t("coSheet.address")} htmlFor="co-address">
              <Input id="co-address" value={form.address} onChange={set("address")} />
            </Field>
            <Field label={t("coSheet.sector")} htmlFor="co-sector">
              <SelectNative
                id="co-sector"
                value={form.sector}
                onChange={(v) => setForm((f) => ({ ...f, sector: v }))}
                placeholder={t("kit.none")}
                options={SECTORS.map((value) => ({ value, label: SECTOR_LABELS[value][lang === "en" ? "en" : "fr"] }))}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("kit.saving") : form.id ? t("common.save") : t("coSheet.create")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
