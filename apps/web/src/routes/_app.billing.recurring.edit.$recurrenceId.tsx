import { createFileRoute } from "@tanstack/react-router"
import { PageHeader } from "@/components/crm/kit"
import { InvoiceForm } from "@/components/billing/invoice-form"
import type { InvoiceFormInitial } from "@/components/billing/invoice-form"
import { useT } from "@/i18n"
import { fullName } from "@/lib/format"
import type { InvoiceTemplate } from "@/lib/invoice-math"
import type { RecurrenceMode } from "@/lib/recurring"
import { getBillingSettings } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { getRecurrence } from "@/server/recurring"

export const Route = createFileRoute("/_app/billing/recurring/edit/$recurrenceId")({
  loader: async ({ params }) => {
    const [detail, settings, companies, contacts] = await Promise.all([
      getRecurrence({ data: { id: params.recurrenceId } }),
      getBillingSettings(),
      listCompanies({}),
      listContacts({}),
    ])
    return {
      detail,
      settings,
      companies: companies.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c), email: c.email })),
    }
  },
  component: EditRecurringPage,
})

function EditRecurringPage() {
  const { detail, settings, companies, contacts } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  const r = detail.recurrence
  const initial: InvoiceFormInitial = {
    id: r.id,
    companyId: r.companyId ?? "",
    contactId: r.contactId ?? "",
    clientName: r.clientName,
    clientAddress: r.clientAddress ?? "",
    clientTaxId: r.clientTaxId ?? "",
    clientEmail: r.clientEmail ?? "",
    issueDate: r.nextDate,
    dueDate: r.nextDate,
    template: r.template as InvoiceTemplate,
    applyStamp: r.applyStamp,
    applyWithholding: r.withholdingRate > 0,
    withholdingRate: r.withholdingRate > 0 ? String(r.withholdingRate) : "",
    recurrence: { intervalMonths: String(r.intervalMonths), endDate: r.endDate ?? "", termsDays: String(r.termsDays), mode: r.mode as RecurrenceMode },
    notes: r.notes ?? "",
    items: r.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice), taxRate: String(i.taxRate) })),
  }
  return (
    <div className="grid max-w-5xl gap-5">
      <PageHeader title={t("rec.form.editTitle", { client: r.clientName })} description={t("rec.form.editHint")} />
      <InvoiceForm kind="recurring" initial={initial} settings={settings} currency={session.currency} companies={companies} contacts={contacts} />
    </div>
  )
}
