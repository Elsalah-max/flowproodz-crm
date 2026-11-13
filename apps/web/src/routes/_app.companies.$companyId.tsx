import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { ArchiveIcon, ArrowLeftIcon, PencilIcon, PlusIcon, UnlinkIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { ConfirmDialog, EmptyState, Pill, SelectNative, STAGE_TONE, useAction } from "@/components/crm/kit"
import { CompanySheet } from "@/components/crm/company-sheet"
import { ContactSheet, EMPTY_CONTACT } from "@/components/crm/contact-sheet"
import { errorMessage, formatDateTime, formatMoney, fullName } from "@/lib/format"
import { archiveCompany, getCompany, linkContact } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { SECTOR_LABELS } from "@/lib/agent-profile"
import { useI18n, useT } from "@/i18n"

export const Route = createFileRoute("/_app/companies/$companyId")({
  loader: async ({ params }) => {
    const [detail, allContacts] = await Promise.all([getCompany({ data: { id: params.companyId } }), listContacts({})])
    return { company: detail.company, contacts: detail.contacts, deals: detail.deals, activities: detail.activities, allContacts }
  },
  errorComponent: CompanyNotFound,
  component: CompanyDetail,
})

function CompanyNotFound({ error }: { error: unknown }) {
  const t = useT()
  return (
    <EmptyState
      title={t("co.notFound")}
      hint={errorMessage(error)}
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/companies" />}>
          {t("co.backList")}
        </Button>
      }
    />
  )
}

function CompanyDetail() {
  const { t, tv, lang } = useI18n()
  const { company, contacts, deals, activities, allContacts } = Route.useLoaderData()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [creating, setCreating] = useState(false)
  const [pick, setPick] = useState("")
  const { run, busy } = useAction()

  const attachable = allContacts.filter((c) => c.companyId !== company.id)

  return (
    <div className="grid gap-6">
      <Button variant="ghost" size="sm" className="w-fit" nativeButton={false} render={<Link to="/companies" />}>
        <ArrowLeftIcon /> {t("co.title")}
      </Button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{company.name}</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}>
            <PencilIcon /> {t("common.edit")}
          </Button>
          <Button variant="outline" onClick={() => setArchiving(true)}>
            <ArchiveIcon /> {t("common.archive")}
          </Button>
        </div>
      </div>

      <section className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            [t("co.col.website"), company.website],
            [t("co.email"), company.email],
            [t("co.col.phone"), company.phone],
            [t("co.col.address"), company.address],
            [t("co.col.sector"), company.sector ? SECTOR_LABELS[company.sector as keyof typeof SECTOR_LABELS]?.[lang === "en" ? "en" : "fr"] : null],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-sm font-medium">{value || <span className="text-muted-foreground">—</span>}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">{t("co.contacts", { count: contacts.length })}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SelectNative
              ariaLabel={t("co.attach")}
              className="w-56"
              value={pick}
              onChange={setPick}
              placeholder={t("co.attachPh")}
              options={attachable.map((c) => ({ value: c.id, label: fullName(c) }))}
            />
            <Button
              variant="outline"
              disabled={!pick || busy}
              onClick={async () => {
                const ok = await run(() => linkContact({ data: { contactId: pick, companyId: company.id } }), t("co.attached"))
                if (ok) setPick("")
              }}
            >
              {t("co.attachBtn")}
            </Button>
            <Button onClick={() => setCreating(true)}>
              <PlusIcon /> {t("co.createContact")}
            </Button>
          </div>
        </div>
        {contacts.length === 0 ? (
          <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{t("co.noContacts")}</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {contacts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                <div>
                  <Link to="/contacts/$contactId" params={{ contactId: c.id }} className="font-medium hover:underline">
                    {fullName(c)}
                  </Link>
                  <p className="text-xs text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(" · ") || "—"}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("co.detachAria", { name: fullName(c) })}
                  disabled={busy}
                  onClick={() => run(() => linkContact({ data: { contactId: c.id, companyId: null } }), t("co.detached"))}
                >
                  <UnlinkIcon /> {t("co.detach")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-2">
          <h2 className="font-medium">{t("co.deals")}</h2>
          {deals.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{t("co.noDeals")}</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {deals.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="font-medium">{d.name}</span>
                  <span className="flex items-center gap-2">
                    {formatMoney(Number(d.amount))}
                    <Pill tone={STAGE_TONE[d.stage]}>{tv("stage", d.stage)}</Pill>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="grid content-start gap-2">
          <h2 className="font-medium">{t("co.activities")}</h2>
          {activities.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{t("co.noActivities")}</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {activities.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className={a.done ? "text-muted-foreground line-through" : "font-medium"}>{a.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {tv("actType", a.type)} · {formatDateTime(a.dueDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <CompanySheet
        open={editing}
        onOpenChange={setEditing}
        initial={{
          id: company.id,
          name: company.name,
          website: company.website ?? "",
          email: company.email ?? "",
          phone: company.phone ?? "",
          address: company.address ?? "",
          sector: company.sector ?? "",
        }}
      />
      <ContactSheet
        open={creating}
        onOpenChange={setCreating}
        initial={{ ...EMPTY_CONTACT, companyId: company.id }}
        companies={[{ id: company.id, name: company.name }]}
      />
      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title={t("co.archiveTitle")}
        description={t("co.archiveHint")}
        confirmLabel={t("common.archive")}
        onConfirm={async () => {
          const ok = await run(() => archiveCompany({ data: { id: company.id } }), t("co.archived"))
          if (ok) await navigate({ to: "/companies" })
        }}
      />
    </div>
  )
}
