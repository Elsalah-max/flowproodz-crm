'use client'

import { useEffect, useState } from "react"
import { ContactsHeader } from "@/components/contacts/contacts-header"
import { ContactsTable } from "@/components/contacts/contacts-table"
import { ContactsToolbar } from "@/components/contacts/contacts-toolbar"
import { useContactsTable } from "@/components/contacts/use-contacts-table"
import { createContact, deleteContact, getCompanies, getContacts, updateContact } from "@/lib/legacy-api"
import { useI18n } from "@/i18n"
import { SelectNative } from "@/components/crm/kit"
import { countryOptions, followPhone } from "@/lib/countries"
import { SECTORS, SECTOR_LABELS } from "@/lib/agent-profile"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

export function ContactsPage() {
  const { t, tp, lang } = useI18n()
  const [data, setData] = useState<any[]>([])
  const [editOpen, setEditOpen] = useState(false)
  const [editForm, setEditForm] = useState<any>({ id: '', firstName: '', lastName: '', name: '', email: '', phone: '', country: '', company: '', companyId: null, status: 'prospect', sector: '' })
  const contacts = useContactsTable(data, (contact: any) => {
    setEditForm({
      id: contact.id,
      firstName: contact.firstName || (contact.name?.split(/\s+/)[0] || ''),
      lastName: contact.lastName || (contact.name?.split(/\s+/).slice(1).join(' ') || ''),
      name: contact.name,
      email: contact.email || '',
      phone: contact.phone || '',
      country: contact.country || '',
      company: contact.company || '',
      companyId: contact.companyId || null,
      status: contact.status || 'prospect',
      sector: contact.sector || '',
    })
    setEditOpen(true)
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [companies, setCompanies] = useState<any[]>([])

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [res, comps] = await Promise.all([getContacts({}), getCompanies({})])
      setData(res as any[])
      setCompanies(comps as any[])
    } catch (e: any) {
      setError(e?.message || t("contacts.loadError"))
      setData([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleAdd = async (contact: any) => {
    try {
      const name = (contact.name || '').trim()
      const parts = name.split(/\s+/)
      const firstName = parts[0] || ''
      const lastName = parts.slice(1).join(' ') || ''
      await createContact({ data: { firstName, lastName, name, email: contact.email, phone: contact.phone, country: contact.country, status: contact.status || 'prospect', sector: contact.sector || null, companyId: contact.companyId || null } })
      await load()
    } catch (e: any) {
      alert(e?.message || t("contacts.createError"))
    }
  }

  const saveEdit = async () => {
    try {
      await updateContact({ data: editForm })
      setEditOpen(false)
      await load()
    } catch (e: any) {
      alert(e?.message || t("contacts.updateError"))
    }
  }

  const confirmDelete = async () => {
    try {
      const ids = contacts.dialog.targets.map((t: any) => t.id)
      for (const id of ids) {
        await deleteContact({ data: { id } })
      }
      contacts.dialog.onOpenChange(false)
      await load()
    } catch (e: any) {
      alert(e?.message || t("contacts.archiveError"))
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <ContactsHeader onAddContact={handleAdd} />

      {loading && <div className="text-sm text-muted-foreground">{t("contacts.loading")}</div>}
      {error && (
        <div className="flex items-center justify-between rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={load}>{t("common.retry")}</Button>
        </div>
      )}

      <ContactsToolbar
        search={contacts.search}
        onSearchChange={contacts.handleSearch}
        status={contacts.status.value}
        onStatusChange={contacts.status.onChange}
        sector={contacts.sector.value}
        onSectorChange={contacts.sector.onChange}
        selectedCount={contacts.selectedCount}
        onBulkDelete={contacts.requestBulkDelete}
        table={contacts.table}
      />

      <ContactsTable
        table={contacts.table}
        totalCount={contacts.totalCount}
      />

      <AlertDialog
        open={contacts.dialog.open}
        onOpenChange={contacts.dialog.onOpenChange}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("contacts.archiveTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tp("contacts.archiveText", contacts.dialog.targets.length)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} variant="destructive">
              {t("common.archive")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet open={editOpen} onOpenChange={setEditOpen}>
        <SheetContent side="right" className="w-full p-6 overflow-y-auto sm:max-w-lg">
          <SheetHeader className="p-0">
            <SheetTitle>{t("contacts.edit")}</SheetTitle>
            <SheetDescription>{t("contacts.editHint")}</SheetDescription>
          </SheetHeader>
          <div className="mt-6 flex flex-col gap-5">
            <div className="space-y-2">
              <Label htmlFor="edit-first">{t("contacts.first")}</Label>
              <Input id="edit-first" value={editForm.firstName || ''} onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-last">{t("contacts.last")}</Label>
              <Input id="edit-last" value={editForm.lastName || ''} onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-email">{t("contacts.email")}</Label>
              <Input id="edit-email" value={editForm.email || ''} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-phone">{t("contacts.phone")}</Label>
              <Input id="edit-phone" value={editForm.phone || ''} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value, country: followPhone(editForm.phone, editForm.country, e.target.value) })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-country">{t("ctSheet.country")}</Label>
              <SelectNative id="edit-country" value={editForm.country || ''} onChange={(country) => setEditForm({ ...editForm, country })} placeholder={t("kit.none")} options={countryOptions(lang)} />
            </div>
            <div className="space-y-2">
              <Label>{t("contacts.company")}</Label>
              <Select value={editForm.companyId || 'none'} onValueChange={(v) => setEditForm({ ...editForm, companyId: v === 'none' ? null : v })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("contacts.pickCompany")}>{(v: string) => (v === "none" ? t("contacts.noCompany") : companies.find((c: any) => c.id === v)?.name)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("contacts.noCompany")}</SelectItem>
                  {companies.map((c: any) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("ctSheet.sector")}</Label>
              <SelectNative
                id="edit-sector"
                value={editForm.sector || ''}
                onChange={(sector) => setEditForm({ ...editForm, sector })}
                placeholder={t("kit.none")}
                options={SECTORS.map((value) => ({ value, label: SECTOR_LABELS[value][lang === "en" ? "en" : "fr"] }))}
              />
            </div>
            <div className="flex justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => setEditOpen(false)}>{t("common.cancel")}</Button>
              <Button onClick={saveEdit}>{t("common.save")}</Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
