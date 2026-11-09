import { createFileRoute, redirect } from "@tanstack/react-router"
import { PageHeader } from "@/components/crm/kit"
import { InvoiceForm } from "@/components/billing/invoice-form"
import type { InvoiceFormInitial } from "@/components/billing/invoice-form"
import { useT } from "@/i18n"
import { fullName } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import type { InvoiceTemplate } from "@/lib/invoice-math"
import { getBillingSettings } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { getQuote } from "@/server/quotes"

export const Route = createFileRoute("/_app/billing/quotes/edit/$quoteId")({
  loader: async ({ params }) => {
    const [detail, settings, companies, contacts] = await Promise.all([
      getQuote({ data: { id: params.quoteId, today: localToday() } }),
      getBillingSettings(),
      listCompanies({}),
      listContacts({}),
    ])
    if (detail.quote.storedStatus !== "draft") throw redirect({ to: "/billing/quotes/$quoteId", params: { quoteId: params.quoteId } })
    return {
      detail,
      settings,
      companies: companies.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c), email: c.email })),
    }
  },
  component: EditQuotePage,
})

function EditQuotePage() {
  const { detail, settings, companies, contacts } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  const q = detail.quote
  const initial: InvoiceFormInitial = {
    id: q.id,
    number: q.number,
    companyId: q.companyId ?? "",
    contactId: q.contactId ?? "",
    clientName: q.clientName,
    clientAddress: q.clientAddress ?? "",
    clientTaxId: q.clientTaxId ?? "",
    clientEmail: q.clientEmail ?? "",
    issueDate: q.issueDate,
    dueDate: q.validUntil,
    template: q.template as InvoiceTemplate,
    applyStamp: q.stamp > 0,
    notes: q.notes ?? "",
    items: detail.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice), taxRate: String(i.taxRate) })),
  }
  return (
    <div className="grid max-w-5xl gap-5">
      <PageHeader title={t("quote.form.editTitle", { number: q.number })} />
      <InvoiceForm kind="quote" initial={initial} settings={settings} currency={session.currency} companies={companies} contacts={contacts} />
    </div>
  )
}
