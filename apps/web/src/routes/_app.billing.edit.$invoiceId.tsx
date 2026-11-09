import { createFileRoute, redirect } from "@tanstack/react-router"
import { PageHeader } from "@/components/crm/kit"
import { InvoiceForm } from "@/components/billing/invoice-form"
import type { InvoiceFormInitial } from "@/components/billing/invoice-form"
import { useT } from "@/i18n"
import { fullName } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import type { InvoiceTemplate } from "@/lib/invoice-math"
import { getBillingSettings, getInvoice } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"

export const Route = createFileRoute("/_app/billing/edit/$invoiceId")({
  loader: async ({ params }) => {
    const [detail, settings, companies, contacts] = await Promise.all([
      getInvoice({ data: { id: params.invoiceId, today: localToday() } }),
      getBillingSettings(),
      listCompanies({}),
      listContacts({}),
    ])
    if (detail.invoice.storedStatus !== "draft") throw redirect({ to: "/billing/$invoiceId", params: { invoiceId: params.invoiceId } })
    return {
      detail,
      settings,
      companies: companies.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c), email: c.email })),
    }
  },
  component: EditInvoicePage,
})

function EditInvoicePage() {
  const { detail, settings, companies, contacts } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  const inv = detail.invoice
  const initial: InvoiceFormInitial = {
    id: inv.id,
    number: inv.number,
    companyId: inv.companyId ?? "",
    contactId: inv.contactId ?? "",
    clientName: inv.clientName,
    clientAddress: inv.clientAddress ?? "",
    clientTaxId: inv.clientTaxId ?? "",
    clientEmail: inv.clientEmail ?? "",
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    template: inv.template as InvoiceTemplate,
    applyStamp: inv.stamp > 0,
    applyWithholding: inv.withholding > 0,
    withholdingRate: inv.withholding > 0 ? String(inv.withholdingRate) : "",
    notes: inv.notes ?? "",
    items: detail.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice), taxRate: String(i.taxRate) })),
  }
  return (
    <div className="grid max-w-5xl gap-5">
      <PageHeader title={t("bill.form.editTitle", { number: inv.number })} />
      <InvoiceForm initial={initial} settings={settings} currency={session.currency} companies={companies} contacts={contacts} />
    </div>
  )
}
