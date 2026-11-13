import { Button } from "@workspace/ui/components/button"
import { PlusIcon } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { getCompanies } from "@/lib/legacy-api"
import { useI18n } from "@/i18n"
import { SelectNative } from "@/components/crm/kit"
import { countryOptions, followPhone } from "@/lib/countries"
import { SECTORS, SECTOR_LABELS } from "@/lib/agent-profile"

export function ContactsHeader({ onAddContact }: { onAddContact?: (c:any)=>void } = {}) {
  const { t, tv, lang } = useI18n()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', phone: '', country: '', companyId: null as string | null, status: 'prospect', sector: '' })
  const [companies, setCompanies] = useState<any[]>([])

  useEffect(() => {
    getCompanies({}).then((res:any[]) => setCompanies(res)).catch(() => setCompanies([]))
  }, [])

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (onAddContact) onAddContact(form)
    setForm({ name: '', email: '', phone: '', country: '', companyId: null, status: 'prospect', sector: '' })
    setOpen(false)
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("contacts.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("contacts.subtitle")}
        </p>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <Button className="gap-2" onClick={() => setOpen(true)}>
          <PlusIcon className="size-4" />
          {t("contacts.new")}
        </Button>
        <SheetContent side="right" className="w-full p-6 overflow-y-auto sm:max-w-lg">
          <SheetHeader className="p-0">
            <SheetTitle>{t("contacts.new")}</SheetTitle>
            <SheetDescription>{t("contacts.newHint")}</SheetDescription>
          </SheetHeader>
          <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-5">
            <div className="space-y-2">
              <Label htmlFor="contact-name">{t("contacts.fullName")}</Label>
              <Input id="contact-name" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-email">{t("contacts.email")}</Label>
              <Input id="contact-email" type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-phone">{t("contacts.phone")}</Label>
              <Input id="contact-phone" type="tel" value={form.phone} onChange={(e) => { const phone = e.target.value; setForm((p) => ({ ...p, phone, country: followPhone(p.phone, p.country, phone) })) }} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-country">{t("ctSheet.country")}</Label>
              <SelectNative id="contact-country" value={form.country} onChange={(country) => setForm((p) => ({ ...p, country }))} placeholder={t("kit.none")} options={countryOptions(lang)} />
            </div>
            <div className="space-y-2">
              <Label>{t("contacts.company")}</Label>
              <Select value={form.companyId || 'none'} onValueChange={(value) => setForm((p) => ({ ...p, companyId: value === 'none' ? null : value }))}>
                <SelectTrigger className="w-full"><SelectValue placeholder={t("contacts.pickCompany")}>{(v: string) => (v === "none" ? t("contacts.noCompany") : companies.find((c: any) => c.id === v)?.name)}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("contacts.noCompany")}</SelectItem>
                  {companies.map((c: any) => (<SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("contacts.status")}</Label>
              <Select value={form.status} onValueChange={(value) => setForm((p) => ({ ...p, status: value || 'prospect' }))}>
                <SelectTrigger className="w-full"><SelectValue>{(v: string) => tv("status", v)}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="prospect">{tv("status", "prospect")}</SelectItem>
                  <SelectItem value="actif">{tv("status", "actif")}</SelectItem>
                  <SelectItem value="inactif">{tv("status", "inactif")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("ctSheet.sector")}</Label>
              <SelectNative
                id="contact-sector"
                value={form.sector}
                onChange={(sector) => setForm((p) => ({ ...p, sector }))}
                placeholder={t("kit.none")}
                options={SECTORS.map((value) => ({ value, label: SECTOR_LABELS[value][lang === "en" ? "en" : "fr"] }))}
              />
            </div>
            <div className="flex justify-end gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
              <Button type="submit">{t("contacts.create")}</Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  )
}
