"use client"

import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { Building2Icon, HandshakeIcon, SearchIcon, UserIcon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@workspace/ui/components/command"
import { fullName } from "@/lib/format"
import { listCompanies } from "@/server/companies"
import { listContacts } from "@/server/contacts"
import { listDeals } from "@/server/deals"
import { useT } from "@/i18n"

type Results = {
  contacts: { id: string; name: string; hint: string }[]
  companies: { id: string; name: string; hint: string }[]
  deals: { id: string; name: string; hint: string }[]
}
const EMPTY: Results = { contacts: [], companies: [], deals: [] }

/** Recherche globale (Ctrl/⌘ + K) dans vos contacts, entreprises et opportunités. */
export function HeaderSearch() {
  const t = useT()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<Results>(EMPTY)
  const navigate = useNavigate()

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setOpen((v) => !v)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  React.useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setResults(EMPTY)
      return
    }
    const timer = setTimeout(async () => {
      try {
        const [c, co, d] = await Promise.all([listContacts({ data: { q } }), listCompanies({ data: { q } }), listDeals({ data: { q } })])
        setResults({
          contacts: c.slice(0, 5).map((x) => ({ id: x.id, name: fullName(x), hint: x.companyName ?? x.email ?? "" })),
          companies: co.slice(0, 5).map((x) => ({ id: x.id, name: x.name, hint: x.website ?? "" })),
          deals: d.slice(0, 5).map((x) => ({ id: x.id, name: x.name, hint: x.stage })),
        })
      } catch {
        setResults(EMPTY)
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [query])

  const go = (to: "/contacts/$contactId" | "/companies/$companyId" | "/deals", id?: string) => {
    setOpen(false)
    setQuery("")
    if (to === "/contacts/$contactId" && id) void navigate({ to, params: { contactId: id } })
    else if (to === "/companies/$companyId" && id) void navigate({ to, params: { companyId: id } })
    else void navigate({ to: "/deals" })
  }

  const none = results.contacts.length + results.companies.length + results.deals.length === 0

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative hidden w-64 rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-ring md:block"
      >
        <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <div className="flex h-8 w-full items-center rounded-lg border border-border/70 bg-muted/30 pr-12 pl-8 text-left text-sm text-muted-foreground transition-colors hover:bg-muted/50">
          {t("header.search")}
        </div>
        <kbd className="pointer-events-none absolute top-1/2 right-2 flex h-5 -translate-y-1/2 items-center gap-0.5 rounded border border-border/70 bg-background px-1.5 text-[10px] font-medium text-muted-foreground">
          <span>⌘</span>
          <span>K</span>
        </kbd>
      </button>

      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground md:hidden" aria-label={t("common.search")} onClick={() => setOpen(true)}>
        <SearchIcon className="size-4" />
      </Button>

      <CommandDialog open={open} onOpenChange={setOpen}>
        <Command shouldFilter={false}>
          <CommandInput placeholder={t("header.searchPlaceholder")} value={query} onValueChange={setQuery} />
          <CommandList>
            {query.trim().length < 2 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t("header.searchMin")}</p>
            ) : (
              none && <CommandEmpty>{t("header.searchNone")}</CommandEmpty>
            )}
            {results.contacts.length > 0 && (
              <CommandGroup heading={t("nav.contacts")}>
                {results.contacts.map((r) => (
                  <CommandItem key={r.id} value={`c-${r.id}`} onSelect={() => go("/contacts/$contactId", r.id)}>
                    <UserIcon />
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{r.hint}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {results.companies.length > 0 && (
              <CommandGroup heading={t("nav.companies")}>
                {results.companies.map((r) => (
                  <CommandItem key={r.id} value={`e-${r.id}`} onSelect={() => go("/companies/$companyId", r.id)}>
                    <Building2Icon />
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{r.hint}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {results.deals.length > 0 && (
              <CommandGroup heading={t("nav.deals")}>
                {results.deals.map((r) => (
                  <CommandItem key={r.id} value={`d-${r.id}`} onSelect={() => go("/deals")}>
                    <HandshakeIcon />
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{r.hint}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}
