import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { CopyIcon, DownloadIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { z } from "zod"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/ui/components/table"
import { ConfirmDialog, EmptyState, Field, PageHeader, SearchInput, SelectNative, useAction } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { formatDate, formatMoneyExact } from "@/lib/format"
import { addDays, localToday } from "@/lib/invoice-math"
import { deleteExpense, listExpenses, saveExpense } from "@/server/expenses"
import type { ExpenseRow } from "@/server/expenses"
import { EXPENSE_CATEGORIES } from "@/server/util"
import type { ExpenseCategory } from "@/server/util"

const DAY = /^\d{4}-\d{2}-\d{2}$/

function monthRange(offset = 0) {
  const t = localToday()
  const d = new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 + offset, 1)
  const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  const to = addDays(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`, -1)
  return { from, to }
}

export const Route = createFileRoute("/_app/billing/expenses")({
  validateSearch: z.object({
    de: z.string().regex(DAY).optional(),
    a: z.string().regex(DAY).optional(),
    categorie: z.enum(EXPENSE_CATEGORIES).optional(),
    q: z.string().optional(),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    if (context.session.role !== "owner") return null
    const range = monthRange()
    return listExpenses({
      data: { from: deps.de ?? range.from, to: deps.a ?? range.to, category: deps.categorie, q: deps.q },
    })
  },
  component: ExpensesPage,
})

type Draft = {
  id?: string
  spentAt: string
  category: ExpenseCategory
  label: string
  amount: string
  supplier: string
  notes: string
}

const emptyDraft = (): Draft => ({ spentAt: localToday(), category: "Salaires", label: "", amount: "", supplier: "", notes: "" })

function csvCell(v: string | number | null | undefined) {
  const s = String(v ?? "")
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function OwnerOnly() {
  return (
    <EmptyState
      title="Réservé au propriétaire de l'espace"
      hint="Les dépenses et les résultats (salaires, bénéfice) ne sont visibles que par le propriétaire."
    />
  )
}

function ExpensesPage() {
  const expenses = Route.useLoaderData()
  const search = Route.useSearch()
  const { session } = Route.useRouteContext()
  const navigate = useNavigate({ from: Route.fullPath })
  const [q, setQ] = useState(search.q ?? "")
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout>>()
  const [sheet, setSheet] = useState<{ open: boolean; draft: Draft }>({ open: false, draft: emptyDraft() })
  const [toDelete, setToDelete] = useState<ExpenseRow | null>(null)
  const { run } = useAction()

  if (expenses === null) return <OwnerOnly />

  const range = monthRange()
  const from = search.de ?? range.from
  const to = search.a ?? range.to
  const cur = session.currency
  const total = expenses.reduce((n, e) => n + e.amount, 0)
  const byCat = new Map<string, number>()
  for (const e of expenses) byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount)
  const topCats = [...byCat.entries()].sort((a, b) => b[1] - a[1])

  const setPeriod = (p: { from: string; to: string }) => void navigate({ search: (s) => ({ ...s, de: p.from, a: p.to }) })
  const year = localToday().slice(0, 4)
  const presets = [
    { label: "Ce mois", ...monthRange(0) },
    { label: "Mois dernier", ...monthRange(-1) },
    { label: "Cette année", from: `${year}-01-01`, to: `${year}-12-31` },
  ]

  const onSearch = (value: string) => {
    setQ(value)
    clearTimeout(timer)
    setTimer(setTimeout(() => void navigate({ search: (s) => ({ ...s, q: value || undefined }), replace: true }), 250))
  }

  const fromRow = (e: ExpenseRow, copy = false): Draft => ({
    id: copy ? undefined : e.id,
    spentAt: copy ? localToday() : e.spentAt,
    category: e.category as ExpenseCategory,
    label: e.label,
    amount: String(e.amount),
    supplier: e.supplier ?? "",
    notes: e.notes ?? "",
  })

  const exportCsv = () => {
    if (expenses.length === 0) return toast.error("Aucune dépense sur cette période")
    const n = (v: number) => v.toFixed(3).replace(".", ",")
    const rows = [
      ["Date", "Catégorie", "Libellé", "Fournisseur", "Montant", "Notes"],
      ...expenses.map((e) => [e.spentAt, e.category, e.label, e.supplier, n(e.amount), e.notes]),
    ]
    const csv = "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n")
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    a.download = `depenses-${from}_${to}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const newButton = (
    <Button onClick={() => setSheet({ open: true, draft: emptyDraft() })}>
      <PlusIcon /> Nouvelle dépense
    </Button>
  )

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Dépenses"
        description="Salaires, loyer, fournisseurs… pour connaître votre vrai bénéfice"
        actions={
          <>
            <Link to="/billing/results" className={buttonVariants({ variant: "outline" })}>
              Voir les résultats
            </Link>
            <Button variant="outline" onClick={exportCsv}>
              <DownloadIcon /> Exporter (CSV)
            </Button>
            {newButton}
          </>
        }
      />

      <div className="flex flex-wrap items-end gap-2">
        {presets.map((p) => (
          <Button
            key={p.label}
            size="sm"
            variant={p.from === from && p.to === to ? "secondary" : "ghost"}
            onClick={() => setPeriod(p)}
          >
            {p.label}
          </Button>
        ))}
        <Field label="Du" htmlFor="e-from">
          <Input id="e-from" type="date" value={from} onChange={(e) => e.target.value && setPeriod({ from: e.target.value, to })} />
        </Field>
        <Field label="Au" htmlFor="e-to">
          <Input id="e-to" type="date" value={to} onChange={(e) => e.target.value && setPeriod({ from, to: e.target.value })} />
        </Field>
        <SelectNative
          ariaLabel="Catégorie"
          className="w-56"
          value={search.categorie ?? ""}
          placeholder="Toutes les catégories"
          onChange={(v) => void navigate({ search: (s) => ({ ...s, categorie: (v || undefined) as ExpenseCategory | undefined }) })}
          options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))}
        />
      </div>
      <SearchInput value={q} onChange={onSearch} placeholder="Rechercher libellé, fournisseur…" />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total de la période</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums" data-testid="expense-total">
            {formatMoneyExact(total, cur)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {expenses.length} dépense{expenses.length > 1 ? "s" : ""}
          </p>
        </div>
        {topCats.slice(0, 3).map(([c, v]) => (
          <div key={c} className="rounded-xl border bg-card p-4">
            <p className="truncate text-xs text-muted-foreground">{c}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoneyExact(v, cur)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{total > 0 ? Math.round((v / total) * 100) : 0} % du total</p>
          </div>
        ))}
      </div>

      {expenses.length === 0 ? (
        <EmptyState
          title="Aucune dépense sur cette période"
          hint="Enregistrez vos salaires, loyer et factures fournisseurs pour calculer votre bénéfice."
          action={newButton}
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Libellé</TableHead>
                <TableHead>Catégorie</TableHead>
                <TableHead>Fournisseur</TableHead>
                <TableHead className="text-right">Montant</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{formatDate(e.spentAt)}</TableCell>
                  <TableCell className="font-medium">{e.label}</TableCell>
                  <TableCell>{e.category}</TableCell>
                  <TableCell>{e.supplier ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoneyExact(e.amount, cur)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Dupliquer ${e.label}`}
                        title="Dupliquer (ex. salaire du mois suivant)"
                        onClick={() => setSheet({ open: true, draft: fromRow(e, true) })}
                      >
                        <CopyIcon />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${e.label}`} onClick={() => setSheet({ open: true, draft: fromRow(e) })}>
                        <PencilIcon />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Supprimer ${e.label}`} onClick={() => setToDelete(e)}>
                        <Trash2Icon />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <ExpenseSheet open={sheet.open} onOpenChange={(open) => setSheet((s) => ({ ...s, open }))} initial={sheet.draft} />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title="Supprimer cette dépense ?"
        description={toDelete ? `« ${toDelete.label} » (${formatMoneyExact(toDelete.amount, cur)}) sera définitivement supprimée.` : ""}
        confirmLabel="Supprimer"
        onConfirm={async () => {
          if (toDelete) await run(() => deleteExpense({ data: { id: toDelete.id } }), "Dépense supprimée")
        }}
      />
    </div>
  )
}

function ExpenseSheet({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (open: boolean) => void; initial: Draft }) {
  const [form, setForm] = useState(initial)
  const { run, busy } = useAction()
  useEffect(() => {
    if (open) setForm(initial)
  }, [open, initial])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const amount = Number(form.amount.replace(/\s/g, "").replace(",", "."))
    if (!(amount > 0)) return toast.error("Le montant doit être supérieur à 0")
    const ok = await run(
      () =>
        saveExpense({
          data: {
            id: form.id,
            spentAt: form.spentAt,
            category: form.category,
            label: form.label,
            amount,
            supplier: form.supplier,
            notes: form.notes,
          },
        }),
      form.id ? "Dépense enregistrée" : "Dépense ajoutée",
    )
    if (ok) onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{form.id ? "Modifier la dépense" : "Nouvelle dépense"}</SheetTitle>
            <SheetDescription>Les champs marqués d'un astérisque sont obligatoires.</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label="Date *" htmlFor="x-date">
              <Input id="x-date" type="date" required value={form.spentAt} onChange={(e) => setForm({ ...form, spentAt: e.target.value })} />
            </Field>
            <Field label="Catégorie *" htmlFor="x-cat">
              <SelectNative
                id="x-cat"
                value={form.category}
                onChange={(v) => setForm({ ...form, category: v as ExpenseCategory })}
                options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </Field>
            <Field label="Libellé *" htmlFor="x-label">
              <Input
                id="x-label"
                required
                placeholder="Ex. Salaire Ahmed — octobre"
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
              />
            </Field>
            <Field label="Montant *" htmlFor="x-amount">
              <Input
                id="x-amount"
                required
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </Field>
            <Field label="Fournisseur / bénéficiaire" htmlFor="x-supplier">
              <Input id="x-supplier" value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} />
            </Field>
            <Field label="Notes" htmlFor="x-notes">
              <Textarea id="x-notes" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Enregistrement…" : form.id ? "Enregistrer" : "Ajouter la dépense"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
