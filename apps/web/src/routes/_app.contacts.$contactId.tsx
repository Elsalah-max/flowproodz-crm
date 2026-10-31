import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArchiveIcon, ArrowLeftIcon, PencilIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  CONTACT_STATUS_LABEL,
  CONTACT_STATUS_TONE,
  ConfirmDialog,
  EmptyState,
  Pill,
  STAGE_TONE,
  useAction,
} from "@/components/crm/kit"
import { ContactSheet } from "@/components/crm/contact-sheet"
import { formatDateTime, formatMoney, fullName } from "@/lib/format"
import { archiveContact, getContact } from "@/server/contacts"
import { listCompanies } from "@/server/companies"

export const Route = createFileRoute("/_app/contacts/$contactId")({
  loader: async ({ params }) => {
    const [detail, companies] = await Promise.all([getContact({ data: { id: params.contactId } }), listCompanies({})])
    return { ...detail, companies: companies.map((c) => ({ id: c.id, name: c.name })) }
  },
  errorComponent: ({ error }) => (
    <div className="grid gap-4">
      <EmptyState
        title="Contact introuvable"
        hint={error.message}
        action={
          <Button variant="outline" nativeButton={false} render={<Link to="/contacts" />}>
            Retour aux contacts
          </Button>
        }
      />
    </div>
  ),
  component: ContactDetail,
})

function ContactDetail() {
  const { contact, deals, activities, companies } = Route.useLoaderData()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const { run } = useAction()

  return (
    <div className="grid gap-6">
      <Button variant="ghost" size="sm" className="w-fit" nativeButton={false} render={<Link to="/contacts" />}>
        <ArrowLeftIcon /> Contacts
      </Button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{fullName(contact)}</h1>
          <div className="mt-1">
            <Pill tone={CONTACT_STATUS_TONE[contact.status]}>{CONTACT_STATUS_LABEL[contact.status] ?? contact.status}</Pill>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}>
            <PencilIcon /> Modifier
          </Button>
          <Button variant="outline" onClick={() => setArchiving(true)}>
            <ArchiveIcon /> Archiver
          </Button>
        </div>
      </div>

      <section className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Info label="E-mail" value={contact.email} />
        <Info label="Téléphone" value={contact.phone} />
        <div>
          <p className="text-xs text-muted-foreground">Entreprise</p>
          {contact.companyId ? (
            <Link to="/companies/$companyId" params={{ companyId: contact.companyId }} className="text-sm font-medium hover:underline">
              {contact.companyName}
            </Link>
          ) : (
            <p className="text-sm text-muted-foreground">—</p>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-2">
          <h2 className="font-medium">Opportunités</h2>
          {deals.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Aucune opportunité liée.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {deals.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="font-medium">{d.name}</span>
                  <span className="flex items-center gap-2">
                    {formatMoney(Number(d.amount))}
                    <Pill tone={STAGE_TONE[d.stage]}>{d.stage}</Pill>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="grid content-start gap-2">
          <h2 className="font-medium">Activités</h2>
          {activities.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Aucune activité liée.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {activities.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className={a.done ? "text-muted-foreground line-through" : "font-medium"}>{a.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {a.type} · {formatDateTime(a.dueDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ContactSheet
        open={editing}
        onOpenChange={setEditing}
        companies={companies}
        initial={{
          id: contact.id,
          firstName: contact.firstName,
          lastName: contact.lastName,
          email: contact.email ?? "",
          phone: contact.phone ?? "",
          companyId: contact.companyId ?? "",
          status: contact.status,
        }}
      />
      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title="Archiver ce contact ?"
        description={`${fullName(contact)} sera retiré de la liste active.`}
        confirmLabel="Archiver"
        onConfirm={async () => {
          const ok = await run(() => archiveContact({ data: { id: contact.id } }), "Contact archivé")
          if (ok) await navigate({ to: "/contacts" })
        }}
      />
    </div>
  )
}

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-medium">{value || <span className="text-muted-foreground">—</span>}</p>
    </div>
  )
}
