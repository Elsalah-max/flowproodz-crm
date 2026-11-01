import { useState } from "react"
import type { ReactNode } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import {
  ArchiveIcon,
  ArrowLeftIcon,
  CheckIcon,
  FileTextIcon,
  HandshakeIcon,
  MailIcon,
  MessageCircleIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  RotateCcwIcon,
  UserCheckIcon,
} from "lucide-react"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import {
  CONTACT_STATUS_LABEL,
  CONTACT_STATUS_TONE,
  ConfirmDialog,
  Pill,
  RouteError,
  STAGE_TONE,
  useAction,
} from "@/components/crm/kit"
import { ContactSheet } from "@/components/crm/contact-sheet"
import { ActivitySheet, EMPTY_ACTIVITY } from "@/components/crm/activity-sheet"
import type { ActivityDraft } from "@/components/crm/activity-sheet"
import { ContactSocialCard } from "@/components/contacts/details/contact-social-card"
import { StatusPill } from "@/components/billing/billing-ui"
import { formatDate, formatDateTime, formatMoney, formatMoneyExact, fullName } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { setActivityDone } from "@/server/activities"
import { listInvoices } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { archiveContact, getContact, setContactStatus } from "@/server/contacts"

export const Route = createFileRoute("/_app/contacts/$contactId")({
  loader: async ({ params }) => {
    const [detail, invoices, companies] = await Promise.all([
      getContact({ data: { id: params.contactId } }),
      listInvoices({ data: { today: localToday(), contactId: params.contactId } }),
      listCompanies({}),
    ])
    return { ...detail, invoices, companies: companies.map((c) => ({ id: c.id, name: c.name })) }
  },
  component: ContactPage,
  errorComponent: ContactNotFound,
})

function ContactNotFound({ error }: { error: Error }) {
  if (!/introuvable/i.test(error.message)) return <RouteError error={error} />
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <h2 className="text-lg font-semibold">Contact introuvable</h2>
      <p className="text-sm text-muted-foreground">Ce contact a peut-être été archivé ou n'existe pas.</p>
      <Link to="/contacts" className={buttonVariants({ variant: "outline" })}>
        <ArrowLeftIcon /> Retour aux contacts
      </Link>
    </div>
  )
}

function Section({ title, count, action, children }: { title: string; count: number; action?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {title} <span className="font-normal text-muted-foreground">({count})</span>
        </h2>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>

function ContactPage() {
  const { contact: c, deals, activities, conversations, invoices, companies } = Route.useLoaderData()
  const navigate = useNavigate()
  const { run, busy } = useAction()
  const name = fullName(c)
  const [editOpen, setEditOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [task, setTask] = useState<{ open: boolean; draft: ActivityDraft }>({ open: false, draft: EMPTY_ACTIVITY })

  const newTask = () =>
    setTask({ open: true, draft: { ...EMPTY_ACTIVITY, contactId: c.id, companyId: c.companyId ?? "" } })

  return (
    <div className="grid gap-4">
      <Link to="/contacts" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Contacts
      </Link>

      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{name}</h1>
              <Pill tone={CONTACT_STATUS_TONE[c.status] ?? "neutral"}>{CONTACT_STATUS_LABEL[c.status] ?? c.status}</Pill>
            </div>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {c.companyId && c.companyName && (
                <Link to="/companies/$companyId" params={{ companyId: c.companyId }} className="hover:underline">
                  {c.companyName}
                </Link>
              )}
              {c.email && (
                <a href={`mailto:${c.email}`} className="flex items-center gap-1 hover:underline">
                  <MailIcon className="size-3.5" /> {c.email}
                </a>
              )}
              {c.phone && (
                <a href={`tel:${c.phone.replace(/\s+/g, "")}`} className="flex items-center gap-1 hover:underline">
                  <PhoneIcon className="size-3.5" /> {c.phone}
                </a>
              )}
              <span>Ajouté le {formatDate(c.createdAt)}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.status === "prospect" && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => run(() => setContactStatus({ data: { id: c.id, status: "actif" } }), `${name} est maintenant client`)}
              >
                <UserCheckIcon /> Convertir en client
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <PencilIcon /> Modifier le contact
            </Button>
            <Button variant="ghost" size="icon" aria-label={`Archiver ${name}`} onClick={() => setArchiveOpen(true)}>
              <ArchiveIcon />
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid content-start gap-4 lg:col-span-2">
          <Section
            title="Opportunités"
            count={deals.length}
            action={
              <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/deals", search: { vue: "liste", contact: c.id } })}>
                <HandshakeIcon /> Nouvelle opportunité
              </Button>
            }
          >
            {deals.length === 0 ? (
              <Empty>Aucune opportunité avec ce contact.</Empty>
            ) : (
              <ul className="divide-y">
                {deals.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="font-medium">{d.name}</span>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{formatMoney(Number(d.amount))}</span>
                      <Pill tone={STAGE_TONE[d.stage] ?? "neutral"}>{d.stage}</Pill>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Activités"
            count={activities.length}
            action={
              <Button size="sm" variant="outline" onClick={newTask}>
                <PlusIcon /> Nouvelle activité
              </Button>
            }
          >
            {activities.length === 0 ? (
              <Empty>Aucune activité. Planifiez un appel ou une relance.</Empty>
            ) : (
              <ul className="divide-y">
                {activities.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      aria-label={a.done ? `Rouvrir ${a.title}` : `Terminer ${a.title}`}
                      onClick={() =>
                        run(() => setActivityDone({ data: { id: a.id, done: !a.done } }), a.done ? "Activité rouverte" : "Activité terminée")
                      }
                    >
                      {a.done ? <RotateCcwIcon /> : <CheckIcon />}
                    </Button>
                    <span className={`flex-1 ${a.done ? "text-muted-foreground line-through" : ""}`}>{a.title}</span>
                    <Pill tone="neutral">{a.type}</Pill>
                    <span className="w-32 text-right text-xs text-muted-foreground">
                      {a.dueDate ? formatDateTime(a.dueDate) : "Sans échéance"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Conversations" count={conversations.length}>
            {conversations.length === 0 ? (
              <Empty>Aucune conversation. Les messages WhatsApp, e-mail ou formulaire de ce contact apparaîtront ici.</Empty>
            ) : (
              <ul className="divide-y">
                {conversations.map((v) => (
                  <li key={v.id} className="flex items-center gap-3 py-2 text-sm">
                    <MessageCircleIcon className="size-4 text-muted-foreground" />
                    <Link to="/inbox" search={{ id: v.id }} className="flex-1 truncate hover:underline">
                      {v.subject}
                    </Link>
                    <Pill tone="neutral">{v.channel}</Pill>
                    <Pill tone={v.status === "open" ? "blue" : "green"}>{v.status === "open" ? "Ouverte" : "Résolue"}</Pill>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Factures"
            count={invoices.length}
            action={
              <Link to="/billing/new" className={buttonVariants({ size: "sm", variant: "outline" })}>
                <FileTextIcon /> Nouvelle facture
              </Link>
            }
          >
            {invoices.length === 0 ? (
              <Empty>Aucune facture pour ce contact.</Empty>
            ) : (
              <ul className="divide-y">
                {invoices.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 py-2 text-sm">
                    <Link to="/billing/$invoiceId" params={{ invoiceId: i.id }} className="flex-1 font-medium hover:underline">
                      {i.number}
                    </Link>
                    <span className="text-xs text-muted-foreground">{formatDate(i.issueDate)}</span>
                    <span className="tabular-nums">{formatMoneyExact(i.total, i.currency)}</span>
                    <StatusPill status={i.status} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="grid content-start gap-4">
          <ContactSocialCard
            contact={{ ...c, name, company: c.companyName ?? undefined, phone: c.phone ?? undefined }}
            onChanged={() => undefined}
          />
        </div>
      </div>

      <ContactSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        companies={companies}
        initial={{
          id: c.id,
          firstName: c.firstName,
          lastName: c.lastName,
          email: c.email ?? "",
          phone: c.phone ?? "",
          companyId: c.companyId ?? "",
          status: c.status,
        }}
      />
      <ActivitySheet
        open={task.open}
        onOpenChange={(open) => setTask((t) => ({ ...t, open }))}
        initial={task.draft}
        contacts={[{ id: c.id, name }]}
        companies={companies}
        deals={deals.map((d) => ({ id: d.id, name: d.name }))}
      />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title="Archiver ce contact ?"
        description={`${name} sera retiré de vos listes. Ses factures et conversations sont conservées.`}
        confirmLabel="Archiver"
        onConfirm={async () => {
          if (await run(() => archiveContact({ data: { id: c.id } }), "Contact archivé")) void navigate({ to: "/contacts" })
        }}
      />
    </div>
  )
}
