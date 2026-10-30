"use client"

import * as React from "react"

import { navigation } from "@/config/navigation"

import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { TeamSwitcher } from "@/components/team-switcher"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from "@workspace/ui/components/sidebar"

import { ScrollArea } from "@workspace/ui/components/scroll-area"

import { LayoutDashboardIcon } from "lucide-react"

const data = {
  user: {
    name: "Léa Martin",
    email: "lea@flowproodz.demo",
    role: "Administrateur",
    avatar: "https://untitledui.com/images/avatars/aliah-lane",
  },

  space: {
    name: "Flowproodz Démo",
    logo: <LayoutDashboardIcon className="size-4" />,
    plan: "CRM de démonstration",
  },

  teams: [
    {
      name: "Flowproodz",
      logo: <LayoutDashboardIcon className="size-4" />,
      plan: "Démo",
    },
  ],
}

export function AppSidebar({
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  return (
    <Sidebar variant="inset" {...props} collapsible="icon">
      <SidebarHeader className="flex flex-col gap-1">
        <div className="flex items-center gap-2 px-4 py-3">
          {data.space.logo}
          <span className="font-semibold text-foreground">
            {data.space.name}
          </span>
        </div>
        <TeamSwitcher teams={data.teams} />
      </SidebarHeader>

      <SidebarContent>
        <ScrollArea className="h-full">
          <NavMain groups={navigation} />
        </ScrollArea>
      </SidebarContent>

      <SidebarFooter className="px-4 py-3 border-t">
        <NavUser user={data.user} />
        <div className="mt-3 text-xs text-muted-foreground px-2">
          Mode démonstration — données stockées sur cet appareil
        </div>
      </SidebarFooter>

      <SidebarRail className="hover:bg-transparent hover:after:bg-transparent" />
    </Sidebar>
  )
}
