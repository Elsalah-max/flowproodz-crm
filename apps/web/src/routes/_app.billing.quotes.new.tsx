import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { PageHeader } from "@/components/crm/kit"
import { InvoiceForm, emptyInvoice } from "@/components/billing/invoice-form"
import { useT } from "@/i18n"
import { fullName } from "@/lib/format"
import { getBillingSettings } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"

export const Route = createFileRoute("/_app/billing/quotes/new")({
  // ?contact=… : devis préparé depuis la fiche d'un contact.
  validateSearch: z.object({ contact: z.string().optional() }),
  loader: async () => {
    const [settings, companies, contacts] = await Promise.all([getBillingSettings(), listCompanies({}), listContacts({})])
    return {
      settings,
      companies: companies.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c), email: c.email })),
    }
  },
  component: NewQuotePage,
})

function NewQuotePage() {
  const { settings, companies, contacts } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const search = Route.useSearch()
  const t = useT()
  const initial = emptyInvoice(settings, "quote")
  const pre = search.contact ? contacts.find((c) => c.id === search.contact) : undefined
  if (pre) Object.assign(initial, { contactId: pre.id, clientName: pre.name, clientEmail: pre.email ?? "" })
  return (
    <div className="grid max-w-5xl gap-5">
      <PageHeader title={t("quote.form.newTitle")} description={t("quote.form.newHint")} />
      <InvoiceForm kind="quote" initial={initial} settings={settings} currency={session.currency} companies={companies} contacts={contacts} />
    </div>
  )
}
