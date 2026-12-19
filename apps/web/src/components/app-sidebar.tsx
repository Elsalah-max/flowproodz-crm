"use client"

import type * as React from "react"
import { useRouteContext } from "@tanstack/react-router"

import { ADMIN_NAV, navigation } from "@/config/navigation"
import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { useT } from "@/i18n"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from "@workspace/ui/components/sidebar"
import { ScrollArea } from "@workspace/ui/components/scroll-area"

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { session } = useRouteContext({ from: "/_app" })
  const t = useT()
  const all = session.platformAdmin ? [...navigation, ...ADMIN_NAV] : navigation
  // Les entrées « ownerOnly » (dépenses, résultats) sont masquées aux membres.
  const groups = all.map((g) => ({
    ...g,
    items: g.items.filter((i) => !("ownerOnly" in i && i.ownerOnly) || session.role === "owner"),
  }))

  return (
    <Sidebar variant="inset" {...props} collapsible="icon">
      <SidebarHeader>
        <div className="px-2 py-3">
          <img src="/brand/logo-white.png" alt="Flowproodz" className="h-7 w-auto group-data-[collapsible=icon]:hidden" />
          <img src="/brand/symbol-white.png" alt="Flowproodz" className="hidden h-7 w-auto group-data-[collapsible=icon]:block" />
          <p className="mt-2 truncate text-xs text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
            {session.organizationName}
          </p>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <ScrollArea className="h-full">
          <NavMain groups={groups} />
        </ScrollArea>
      </SidebarContent>

      <SidebarFooter className="px-4 py-3">
        <NavUser
          user={{
            name: session.name,
            email: session.email,
            role: session.role === "owner" ? t("user.owner") : t("user.member"),
          }}
        />
      </SidebarFooter>

      <SidebarRail className="hover:bg-transparent hover:after:bg-transparent" />
    </Sidebar>
  )
}
