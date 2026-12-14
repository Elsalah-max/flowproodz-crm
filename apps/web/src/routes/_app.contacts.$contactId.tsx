import { useState } from "react"
import type { ReactNode } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import {
  ArchiveIcon,
  ArrowLeftIcon,
  BotIcon,
  BotOffIcon,
  CheckIcon,
  FileTextIcon,
  GlobeIcon,
  HandshakeIcon,
  MailIcon,
  MessageCircleIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  RotateCcwIcon,
  UserCheckIcon,
} from "lucide-react"
import { countryLabel } from "@/lib/countries"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import {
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
import { ContactNotes } from "@/components/contacts/details/contact-notes"
import { ContactFieldsCard } from "@/components/contacts/details/contact-fields-card"
import { ContactAliasesCard } from "@/components/contacts/details/contact-aliases-card"
import { ClientOwnershipCard } from "@/components/contacts/details/client-ownership-card"
import { ClientDocumentsCard } from "@/components/contacts/details/client-documents-card"
import { ClientCampaignsCard } from "@/components/contacts/details/client-campaigns-card"
import { StatusPill } from "@/components/billing/billing-ui"
import { errorMessage, formatDate, formatDateTime, formatMoney, formatMoneyExact, fullName } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import { setActivityDone } from "@/server/activities"
import { listInvoices } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { archiveContact, getContact, setContactAgentDisabled, setContactStatus } from "@/server/contacts"
import { listContactCampaigns, listContactDocuments } from "@/server/clients"
import { listContactAliases } from "@/server/inbox-attach"
import { listMembers } from "@/server/team"
import { useI18n, useT } from "@/i18n"
import { useContactSummary } from "@/components/agent/contact-summary"
import { ContactBriefCard } from "@/components/agent/contact-brief-card"

export const Route = createFileRoute("/_app/contacts/$contactId")({
  loader: async ({ params }) => {
    const [detail, invoices, companies, campaigns, documents, members, aliases] = await Promise.all([
      getContact({ data: { id: params.contactId } }),
      listInvoices({ data: { today: localToday(), contactId: params.contactId } }),
      listCompanies({}),
      listContactCampaigns({ data: { contactId: params.contactId } }),
      listContactDocuments({ data: { contactId: params.contactId } }),
      listMembers({}),
      listContactAliases({ data: { contactId: params.contactId } }),
    ])
    return {
      contact: detail.contact,
      deals: detail.deals,
      activities: detail.activities,
      conversations: detail.conversations,
      notes: detail.notes,
      invoices,
      companies: companies.map((c) => ({ id: c.id, name: c.name })),
      campaigns,
      documents,
      members: members.map((m) => ({ userId: m.userId, name: m.name })),
      aliases,
    }
  },
  component: ContactPage,
  errorComponent: ContactNotFound,
})

function ContactNotFound({ error }: { error: unknown }) {
  const t = useT()
  if (!/introuvable/i.test(errorMessage(error))) return <RouteError error={error} />
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <h2 className="text-lg font-semibold">{t("ct.notFound")}</h2>
      <p className="text-sm text-muted-foreground">{t("ct.notFoundHint")}</p>
      <Link to="/contacts" className={buttonVariants({ variant: "outline" })}>
        <ArrowLeftIcon /> {t("ct.backList")}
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
  const { contact: c, deals, activities, conversations, invoices, companies, notes, campaigns, documents, members, aliases } = Route.useLoaderData()
  const navigate = useNavigate()
  const { t, tv, lang } = useI18n()
  const { run, busy } = useAction()
  const name = fullName(c)
  const [editOpen, setEditOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [task, setTask] = useState<{ open: boolean; draft: ActivityDraft }>({ open: false, draft: EMPTY_ACTIVITY })
  const agentSummary = useContactSummary(c.id)

  const newTask = () =>
    setTask({ open: true, draft: { ...EMPTY_ACTIVITY, contactId: c.id, companyId: c.companyId ?? "" } })

  return (
    <div className="grid gap-4">
      <Link to="/contacts" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> {t("ct.back")}
      </Link>

      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{name}</h1>
              <Pill tone={CONTACT_STATUS_TONE[c.status] ?? "neutral"}>{tv("status", c.status)}</Pill>
              {c.agentDisabled && <Pill tone="amber">{lang === "en" ? "Agent off (manual)" : "Agent désactivé (manuel)"}</Pill>}
              {c.sector && (
                <Pill tone="neutral">{c.sector}</Pill>
              )}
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
              {c.country && (
                <span className="flex items-center gap-1">
                  <GlobeIcon className="size-3.5" /> {countryLabel(c.country, lang)}
                </span>
              )}
              <span>{t("ct.added", { date: formatDate(c.createdAt) })}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {agentSummary.button}
            <Button
              variant={c.agentDisabled ? "secondary" : "outline"}
              disabled={busy}
              onClick={() =>
                run(
                  () => setContactAgentDisabled({ data: { id: c.id, disabled: !c.agentDisabled } }),
                  c.agentDisabled
                    ? lang === "en"
                      ? `Agent re-enabled for ${name}`
                      : `Agent réactivé pour ${name}`
                    : lang === "en"
                      ? `Agent disabled for ${name} (manual replies only, auto-summary kept)`
                      : `Agent désactivé pour ${name} (réponses manuelles uniquement, résumé CRM conservé)`,
                )
              }
            >
              {c.agentDisabled ? <BotOffIcon /> : <BotIcon />}
              {c.agentDisabled
                ? lang === "en"
                  ? "Re-enable Agent"
                  : "Réactiver l'Agent"
                : lang === "en"
                  ? "Disable Agent"
                  : "Désactiver l'Agent"}
            </Button>
            {c.status === "prospect" && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => run(() => setContactStatus({ data: { id: c.id, status: "actif" } }), t("leads.converted", { name }))}
              >
                <UserCheckIcon /> {t("leads.convert")}
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <PencilIcon /> {t("ct.edit")}
            </Button>
            <Button variant="ghost" size="icon" aria-label={t("leads.archiveAria", { name })} onClick={() => setArchiveOpen(true)}>
              <ArchiveIcon />
            </Button>
          </div>
        </CardContent>
      </Card>

      {agentSummary.card}
      <ContactBriefCard contactId={c.id} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid content-start gap-4 lg:col-span-2">
          <ContactNotes contactId={c.id} notes={notes} />

          <Section
            title={t("ct.deals")}
            count={deals.length}
            action={
              <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/deals", search: { vue: "liste", contact: c.id } })}>
                <HandshakeIcon /> {t("ct.newDeal")}
              </Button>
            }
          >
            {deals.length === 0 ? (
              <Empty>{t("ct.noDeals")}</Empty>
            ) : (
              <ul className="divide-y">
                {deals.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="font-medium">{d.name}</span>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{formatMoney(Number(d.amount))}</span>
                      <Pill tone={STAGE_TONE[d.stage] ?? "neutral"}>{tv("stage", d.stage)}</Pill>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title={t("ct.activities")}
            count={activities.length}
            action={
              <Button size="sm" variant="outline" onClick={newTask}>
                <PlusIcon /> {t("ct.newActivity")}
              </Button>
            }
          >
            {activities.length === 0 ? (
              <Empty>{t("ct.noActivities")}</Empty>
            ) : (
              <ul className="divide-y">
                {activities.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      aria-label={a.done ? t("ct.reopenAria", { title: a.title }) : t("ct.doneAria", { title: a.title })}
                      onClick={() =>
                        run(() => setActivityDone({ data: { id: a.id, done: !a.done } }), a.done ? t("ct.reopened") : t("ct.doneToast"))
                      }
                    >
                      {a.done ? <RotateCcwIcon /> : <CheckIcon />}
                    </Button>
                    <span className={`flex-1 ${a.done ? "text-muted-foreground line-through" : ""}`}>{a.title}</span>
                    <Pill tone="neutral">{tv("actType", a.type)}</Pill>
                    <span className="w-32 text-right text-xs text-muted-foreground">
                      {a.dueDate ? formatDateTime(a.dueDate) : t("ct.noDue")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={t("ct.conversations")} count={conversations.length}>
            {conversations.length === 0 ? (
              <Empty>{t("ct.noConversations")}</Empty>
            ) : (
              <ul className="divide-y">
                {conversations.map((v) => (
                  <li key={v.id} className="flex items-center gap-3 py-2 text-sm">
                    <MessageCircleIcon className="size-4 text-muted-foreground" />
                    <Link to="/inbox" search={{ id: v.id }} className="flex-1 truncate hover:underline">
                      {v.subject}
                    </Link>
                    <Pill tone="neutral">{tv("channel", v.channel)}</Pill>
                    <Pill tone={v.status === "open" ? "blue" : "green"}>{v.status === "open" ? t("ct.open") : t("ct.resolved")}</Pill>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title={t("ct.invoices")}
            count={invoices.length}
            action={
              <span className="flex flex-wrap gap-2">
                <Link to="/billing/quotes/new" search={{ contact: c.id }} className={buttonVariants({ size: "sm", variant: "outline" })} data-testid="ct-new-quote">
                  <FileTextIcon /> {t("ct.newQuote")}
                </Link>
                <Link to="/billing/new" className={buttonVariants({ size: "sm", variant: "outline" })}>
                  <FileTextIcon /> {t("ct.newInvoice")}
                </Link>
              </span>
            }
          >
            {invoices.length === 0 ? (
              <Empty>{t("ct.noInvoices")}</Empty>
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

          {c.status === "actif" && <ClientCampaignsCard contactId={c.id} campaigns={campaigns} />}
        </div>

        <div className="grid content-start gap-4">
          {c.status === "actif" && <ClientOwnershipCard contactId={c.id} ownerId={c.ownerId} clientSince={c.clientSince} members={members} />}
          {c.status === "actif" && <ClientDocumentsCard contactId={c.id} docs={documents} />}
          <ContactAliasesCard aliases={aliases} />
          <ContactFieldsCard contactId={c.id} fields={c.customFields} />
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
          country: c.country ?? "",
          companyId: c.companyId ?? "",
          status: c.status,
          sector: c.sector ?? "",
        }}
      />
      <ActivitySheet
        open={task.open}
        onOpenChange={(open) => setTask((s) => ({ ...s, open }))}
        initial={task.draft}
        contacts={[{ id: c.id, name }]}
        companies={companies}
        deals={deals.map((d) => ({ id: d.id, name: d.name }))}
      />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={t("ct.archiveTitle")}
        description={t("ct.archiveText", { name })}
        confirmLabel={t("common.archive")}
        onConfirm={async () => {
          if (await run(() => archiveContact({ data: { id: c.id } }), t("ct.archived"))) void navigate({ to: "/contacts" })
        }}
      />
    </div>
  )
}
