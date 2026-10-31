import { createFileRoute } from "@tanstack/react-router"
import { PageHeader } from "@/components/crm/kit"
import { InvoiceForm, emptyInvoice } from "@/components/billing/invoice-form"
import { useT } from "@/i18n"
import { fullName } from "@/lib/format"
import { getBillingSettings } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"

export const Route = createFileRoute("/_app/billing/new")({
  loader: async () => {
    const [settings, companies, contacts] = await Promise.all([getBillingSettings(), listCompanies({}), listContacts({})])
    return {
      settings,
      companies: companies.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c), email: c.email })),
    }
  },
  component: NewInvoicePage,
})

function NewInvoicePage() {
  const { settings, companies, contacts } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const t = useT()
  return (
    <div className="grid max-w-5xl gap-5">
      <PageHeader title={t("bill.form.newTitle")} />
      <InvoiceForm initial={emptyInvoice(settings)} settings={settings} currency={session.currency} companies={companies} contacts={contacts} />
    </div>
  )
}
