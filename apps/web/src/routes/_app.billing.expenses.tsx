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
import { useI18n } from "@/i18n"
import { OwnerOnly } from "@/components/crm/owner-only"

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
    de: z.string().regex(DAY).optional().catch(undefined),
    a: z.string().regex(DAY).optional().catch(undefined),
    categorie: z.enum(EXPENSE_CATEGORIES).optional().catch(undefined),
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


function ExpensesPage() {
  const expenses = Route.useLoaderData()
  const { t, tp, tv } = useI18n()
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
    { label: t("exp.thisMonth"), ...monthRange(0) },
    { label: t("exp.lastMonth"), ...monthRange(-1) },
    { label: t("exp.thisYear"), from: `${year}-01-01`, to: `${year}-12-31` },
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
    if (expenses.length === 0) return toast.error(t("exp.empty"))
    const n = (v: number) => v.toFixed(3).replace(".", ",")
    const rows = [
      [t("exp.col.date"), t("exp.col.category"), t("exp.col.label"), t("exp.col.supplier"), t("exp.col.amount"), t("exp.col.notes")],
      ...expenses.map((e) => [e.spentAt, tv("expCat", e.category), e.label, e.supplier, n(e.amount), e.notes]),
    ]
    const csv = "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n")
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    a.download = `${t("exp.file")}-${from}_${to}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const newButton = (
    <Button onClick={() => setSheet({ open: true, draft: emptyDraft() })}>
      <PlusIcon /> {t("exp.new")}
    </Button>
  )

  return (
    <div className="grid gap-4">
      <PageHeader
        title={t("exp.title")}
        description={t("exp.subtitle")}
        actions={
          <>
            <Link to="/billing/results" className={buttonVariants({ variant: "outline" })}>
              {t("exp.results")}
            </Link>
            <Button variant="outline" onClick={exportCsv}>
              <DownloadIcon /> {t("exp.export")}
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
        <Field label={t("exp.from")} htmlFor="e-from">
          <Input id="e-from" type="date" value={from} onChange={(e) => e.target.value && setPeriod({ from: e.target.value, to })} />
        </Field>
        <Field label={t("exp.to")} htmlFor="e-to">
          <Input id="e-to" type="date" value={to} onChange={(e) => e.target.value && setPeriod({ from, to: e.target.value })} />
        </Field>
        <SelectNative
          ariaLabel={t("exp.category")}
          className="w-56"
          value={search.categorie ?? ""}
          placeholder={t("exp.allCategories")}
          onChange={(v) => void navigate({ search: (s) => ({ ...s, categorie: (v || undefined) as ExpenseCategory | undefined }) })}
          options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: tv("expCat", c) }))}
        />
      </div>
      <SearchInput value={q} onChange={onSearch} placeholder={t("exp.search")} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">{t("exp.total")}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums" data-testid="expense-total">
            {formatMoneyExact(total, cur)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {tp("exp.count", expenses.length)}
          </p>
        </div>
        {topCats.slice(0, 3).map(([c, v]) => (
          <div key={c} className="rounded-xl border bg-card p-4">
            <p className="truncate text-xs text-muted-foreground">{tv("expCat", c)}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoneyExact(v, cur)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("exp.share", { pct: total > 0 ? Math.round((v / total) * 100) : 0 })}</p>
          </div>
        ))}
      </div>

      {expenses.length === 0 ? (
        <EmptyState
          title={t("exp.empty")}
          hint={t("exp.emptyHint")}
          action={newButton}
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="hidden sm:table-cell">{t("exp.col.date")}</TableHead>
                <TableHead>{t("exp.col.label")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("exp.col.category")}</TableHead>
                <TableHead className="hidden md:table-cell">{t("exp.col.supplier")}</TableHead>
                <TableHead className="text-right">{t("exp.col.amount")}</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="hidden sm:table-cell">{formatDate(e.spentAt)}</TableCell>
                  <TableCell className="font-medium whitespace-normal">
                    {e.label}
                    <span className="block text-xs font-normal text-muted-foreground sm:hidden">{formatDate(e.spentAt)}</span>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{tv("expCat", e.category)}</TableCell>
                  <TableCell className="hidden md:table-cell">{e.supplier ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">{formatMoneyExact(e.amount, cur)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-0.5 sm:gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("exp.dupAria", { label: e.label })}
                        title={t("exp.dup")}
                        onClick={() => setSheet({ open: true, draft: fromRow(e, true) })}
                      >
                        <CopyIcon />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t("exp.editAria", { label: e.label })} onClick={() => setSheet({ open: true, draft: fromRow(e) })}>
                        <PencilIcon />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t("exp.deleteAria", { label: e.label })} onClick={() => setToDelete(e)}>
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
        title={t("exp.deleteTitle")}
        description={toDelete ? t("exp.deleteText", { label: toDelete.label, amount: formatMoneyExact(toDelete.amount, cur) }) : ""}
        confirmLabel={t("common.delete")}
        onConfirm={async () => {
          if (toDelete) await run(() => deleteExpense({ data: { id: toDelete.id } }), t("exp.deleted"))
        }}
      />
    </div>
  )
}

function ExpenseSheet({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (open: boolean) => void; initial: Draft }) {
  const { t, tv } = useI18n()
  const [form, setForm] = useState(initial)
  const { run, busy } = useAction()
  useEffect(() => {
    if (open) setForm(initial)
  }, [open, initial])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const amount = Number(form.amount.replace(/\s/g, "").replace(",", "."))
    if (!(amount > 0)) return toast.error(t("exp.amountError"))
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
      form.id ? t("exp.saved") : t("exp.added"),
    )
    if (ok) onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{form.id ? t("exp.edit") : t("exp.new")}</SheetTitle>
            <SheetDescription>{t("kit.required")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label={t("exp.f.date")} htmlFor="x-date">
              <Input id="x-date" type="date" required value={form.spentAt} onChange={(e) => setForm({ ...form, spentAt: e.target.value })} />
            </Field>
            <Field label={t("exp.f.category")} htmlFor="x-cat">
              <SelectNative
                id="x-cat"
                value={form.category}
                onChange={(v) => setForm({ ...form, category: v as ExpenseCategory })}
                options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: tv("expCat", c) }))}
              />
            </Field>
            <Field label={t("exp.f.label")} htmlFor="x-label">
              <Input
                id="x-label"
                required
                placeholder={t("exp.f.labelPh")}
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
              />
            </Field>
            <Field label={t("exp.f.amount")} htmlFor="x-amount">
              <Input
                id="x-amount"
                required
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </Field>
            <Field label={t("exp.f.supplier")} htmlFor="x-supplier">
              <Input id="x-supplier" value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} />
            </Field>
            <Field label={t("exp.f.notes")} htmlFor="x-notes">
              <Textarea id="x-notes" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("kit.saving") : form.id ? t("common.save") : t("exp.add")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
