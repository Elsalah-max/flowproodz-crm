"use client"

import { Link, useNavigate } from "@tanstack/react-router"
import { ChevronsUpDownIcon, DownloadIcon, LogOutIcon, SettingsIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@workspace/ui/components/sidebar"
import { ThemeToggle } from "@workspace/ui/components/theme-toggle"
import { useInstallApp } from "@/components/install-app"
import { toast } from "@/components/toast"
import { errorMessage } from "@/lib/format"
import { signOut } from "@/server/session"
import { useT } from "@/i18n"

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?"
  )
}

export function NavUser({ user }: { user: { name: string; email: string; role: string } }) {
  const { isMobile } = useSidebar()
  const navigate = useNavigate()
  const t = useT()
  const installApp = useInstallApp()

  const handleLogout = async () => {
    try {
      await signOut()
      await navigate({ to: "/login" })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="border border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:!p-0"
              />
            }
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
              {initials(user.name)}
            </span>
            <span className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{user.name}</span>
              <span className="truncate text-xs text-sidebar-foreground/70">{user.email}</span>
            </span>
            <ChevronsUpDownIcon className="ml-auto size-4 text-sidebar-foreground/70" />
          </DropdownMenuTrigger>

          <DropdownMenuContent className="w-56 p-2" side={isMobile ? "bottom" : "right"} align="end" sideOffset={4}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate text-sm font-medium">{user.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {user.role} · {user.email}
                </span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <ThemeToggle labels={{ theme: t("theme.label"), light: t("theme.light"), dark: t("theme.dark"), system: t("theme.system") }} />
            <DropdownMenuItem render={<Link to="/settings" />}>
              <SettingsIcon />
              {t("user.settings")}
            </DropdownMenuItem>
            {installApp.state === "ready" && (
              <DropdownMenuItem onClick={() => void installApp.install()}>
                <DownloadIcon />
                {t("pwa.install")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={handleLogout}>
              <LogOutIcon />
              {t("user.logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
