import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { PageHeader } from "@/components/crm/kit"
import { InvoiceForm, emptyInvoice } from "@/components/billing/invoice-form"
import { useT } from "@/i18n"
import { fullName } from "@/lib/format"
import { localToday } from "@/lib/invoice-math"
import type { InvoiceTemplate } from "@/lib/invoice-math"
import { getBillingSettings, getInvoice } from "@/server/billing"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"

export const Route = createFileRoute("/_app/billing/recurring/new")({
  // ?invoice=… : reprend le client et les lignes d'une facture existante ; ?contact=… : client pré-rempli.
  validateSearch: z.object({ invoice: z.string().optional(), contact: z.string().optional() }),
  loaderDeps: ({ search }) => ({ invoice: search.invoice }),
  loader: async ({ deps }) => {
    const [settings, companies, contacts, source] = await Promise.all([
      getBillingSettings(),
      listCompanies({}),
      listContacts({}),
      deps.invoice ? getInvoice({ data: { id: deps.invoice, today: localToday() } }).catch(() => null) : Promise.resolve(null),
    ])
    return {
      settings,
      source,
      companies: companies.map((c) => ({ id: c.id, name: c.name, address: c.address })),
      contacts: contacts.map((c) => ({ id: c.id, name: fullName(c), email: c.email })),
    }
  },
  component: NewRecurringPage,
})

function NewRecurringPage() {
  const { settings, companies, contacts, source } = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const search = Route.useSearch()
  const t = useT()
  const initial = emptyInvoice(settings, "recurring")
  if (source) {
    const inv = source.invoice
    Object.assign(initial, {
      companyId: inv.companyId ?? "",
      contactId: inv.contactId ?? "",
      clientName: inv.clientName,
      clientAddress: inv.clientAddress ?? "",
      clientTaxId: inv.clientTaxId ?? "",
      clientEmail: inv.clientEmail ?? "",
      template: inv.template as InvoiceTemplate,
      applyStamp: inv.stamp > 0,
      applyWithholding: inv.withholding > 0,
      withholdingRate: inv.withholding > 0 ? String(inv.withholdingRate) : "",
      notes: inv.notes ?? "",
      items: source.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice), taxRate: String(i.taxRate) })),
    })
  } else if (search.contact) {
    const pre = contacts.find((c) => c.id === search.contact)
    if (pre) Object.assign(initial, { contactId: pre.id, clientName: pre.name, clientEmail: pre.email ?? "" })
  }
  return (
    <div className="grid max-w-5xl gap-5">
      <PageHeader
        title={t("rec.form.newTitle")}
        description={source ? t("rec.form.fromInvoice", { number: source.invoice.number }) : t("rec.form.newHint")}
      />
      <InvoiceForm kind="recurring" initial={initial} settings={settings} currency={session.currency} companies={companies} contacts={contacts} />
    </div>
  )
}
