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
import { CONTACT_STATUSES, Field, SelectNative, useAction } from "@/components/crm/kit"
import { useI18n } from "@/i18n"
import { countryOptions, followPhone } from "@/lib/countries"
import { saveContact } from "@/server/contacts"
import { SECTORS, SECTOR_LABELS } from "@/lib/agent-profile"

export type ContactDraft = {
  id?: string
  firstName: string
  lastName: string
  email: string
  phone: string
  country: string
  companyId: string
  status: string
  sector: string
}

export const EMPTY_CONTACT: ContactDraft = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  country: "",
  companyId: "",
  status: "prospect",
  sector: "",
}

export function ContactSheet({
  open,
  onOpenChange,
  initial,
  companies,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: ContactDraft
  companies: { id: string; name: string }[]
  onSaved?: (id: string) => void
}) {
  const { t, tv, lang } = useI18n()
  const [form, setForm] = useState(initial)
  const { run, busy } = useAction()

  useEffect(() => {
    if (open) setForm(initial)
  }, [open, initial])

  const set = (key: keyof ContactDraft) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    let savedId = ""
    const ok = await run(
      async () => {
        const res = await saveContact({
          data: {
            id: form.id,
            firstName: form.firstName,
            lastName: form.lastName,
            email: form.email,
            phone: form.phone,
            country: form.country,
            companyId: form.companyId || null,
            status: form.status as "prospect" | "actif" | "inactif",
            sector: form.sector || null,
          },
        })
        savedId = res.id
      },
      form.id ? t("ctSheet.saved") : t("ctSheet.created"),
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
            <SheetTitle>{form.id ? t("ctSheet.edit") : t("ctSheet.new")}</SheetTitle>
            <SheetDescription>{t("kit.required")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("ctSheet.first")} htmlFor="c-first">
                <Input id="c-first" required value={form.firstName} onChange={set("firstName")} />
              </Field>
              <Field label={t("ctSheet.last")} htmlFor="c-last">
                <Input id="c-last" value={form.lastName} onChange={set("lastName")} />
              </Field>
            </div>
            <Field label={t("ctSheet.email")} htmlFor="c-email">
              <Input id="c-email" type="email" value={form.email} onChange={set("email")} />
            </Field>
            <Field label={t("ctSheet.phone")} htmlFor="c-phone">
              <Input
                id="c-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => {
                  const phone = e.target.value
                  setForm((f) => ({ ...f, phone, country: followPhone(f.phone, f.country, phone) }))
                }}
              />
            </Field>
            <Field label={t("ctSheet.country")} htmlFor="c-country">
              <SelectNative
                id="c-country"
                value={form.country}
                onChange={(v) => setForm((f) => ({ ...f, country: v }))}
                placeholder={t("kit.none")}
                options={countryOptions(lang)}
              />
            </Field>
            <Field label={t("ctSheet.company")} htmlFor="c-company">
              <SelectNative
                id="c-company"
                value={form.companyId}
                onChange={(v) => setForm((f) => ({ ...f, companyId: v }))}
                placeholder={t("kit.noneF")}
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label={t("ctSheet.status")} htmlFor="c-status">
              <SelectNative
                id="c-status"
                value={form.status}
                onChange={(v) => setForm((f) => ({ ...f, status: v }))}
                options={CONTACT_STATUSES.map((value) => ({ value, label: tv("status", value) }))}
              />
            </Field>
            <Field label={t("ctSheet.sector")} htmlFor="c-sector">
              <SelectNative
                id="c-sector"
                value={form.sector}
                onChange={(v) => setForm((f) => ({ ...f, sector: v }))}
                placeholder={t("kit.none")}
                options={SECTORS.map((value) => ({ value, label: SECTOR_LABELS[value][lang === "en" ? "en" : "fr"] }))}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("kit.saving") : form.id ? t("common.save") : t("ctSheet.create")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
