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
import { Field, SelectNative, useAction, CONTACT_STATUS_LABEL } from "@/components/crm/kit"
import { saveContact } from "@/server/contacts"

export type ContactDraft = {
  id?: string
  firstName: string
  lastName: string
  email: string
  phone: string
  companyId: string
  status: string
}

export const EMPTY_CONTACT: ContactDraft = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  companyId: "",
  status: "prospect",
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
            companyId: form.companyId || null,
            status: form.status as "prospect" | "actif" | "inactif",
          },
        })
        savedId = res.id
      },
      form.id ? "Contact enregistré" : "Contact créé",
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
            <SheetTitle>{form.id ? "Modifier le contact" : "Nouveau contact"}</SheetTitle>
            <SheetDescription>Les champs marqués d'un astérisque sont obligatoires.</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Prénom *" htmlFor="c-first">
                <Input id="c-first" required value={form.firstName} onChange={set("firstName")} />
              </Field>
              <Field label="Nom" htmlFor="c-last">
                <Input id="c-last" value={form.lastName} onChange={set("lastName")} />
              </Field>
            </div>
            <Field label="E-mail" htmlFor="c-email">
              <Input id="c-email" type="email" value={form.email} onChange={set("email")} />
            </Field>
            <Field label="Téléphone" htmlFor="c-phone">
              <Input id="c-phone" type="tel" value={form.phone} onChange={set("phone")} />
            </Field>
            <Field label="Entreprise" htmlFor="c-company">
              <SelectNative
                id="c-company"
                value={form.companyId}
                onChange={(v) => setForm((f) => ({ ...f, companyId: v }))}
                placeholder="Aucune"
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label="Statut" htmlFor="c-status">
              <SelectNative
                id="c-status"
                value={form.status}
                onChange={(v) => setForm((f) => ({ ...f, status: v }))}
                options={Object.entries(CONTACT_STATUS_LABEL).map(([value, label]) => ({ value, label }))}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Enregistrement…" : form.id ? "Enregistrer" : "Créer le contact"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
