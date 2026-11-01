"use client"

import { useLocation } from "@tanstack/react-router"

import { SidebarTrigger } from "@workspace/ui/components/sidebar"
import { ADMIN_NAV, navigation } from "@/config/navigation"

import { HeaderNotifications } from "@/components/header-notifications"
import { HeaderCreate } from "@/components/header-create"
import { HeaderSearch } from "@/components/header-search"
import { LanguageSwitcher } from "@/components/crm/language-switcher"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"

type Item = { title: string; url: string; items?: readonly { title: string; url: string }[] }

function titleFor(pathname: string) {
  const all: Item[] = [...navigation, ...ADMIN_NAV].flatMap((g) => g.items as readonly Item[])
  const subs = all.flatMap((i) => i.items ?? [])
  const exact = [...subs, ...all].find((i) => i.url === pathname)
  if (exact) return exact.title
  const parent = all.find((i) => pathname.startsWith(`${i.url}/`))
  return parent?.title ?? "nav.dashboard"
}

export function AppHeader() {
  const { pathname } = useLocation()
  const t = useT()
  return (
    <header className="flex h-14 shrink-0 items-center border-b">
      <div className="flex w-full items-center gap-2 px-3 sm:gap-3 sm:px-4">
        <SidebarTrigger className="size-8 shrink-0" />
        {/* Sur téléphone, chaque page affiche déjà son titre : on garde la place pour les actions. */}
        <div className="hidden h-5 w-px bg-border sm:block" />
        <div className="hidden min-w-0 items-center sm:flex">
          <h1 className="truncate text-sm font-medium">{t(titleFor(pathname) as TKey)}</h1>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <HeaderSearch />
          <LanguageSwitcher />
          <HeaderNotifications />
          <HeaderCreate />
        </div>
      </div>
    </header>
  )
}
