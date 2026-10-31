import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import { ChevronsUpDownIcon, LogOutIcon, SettingsIcon } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@workspace/ui/components/sidebar"
import { ThemeToggle } from "@workspace/ui/components/theme-toggle"
import { ADMIN_NAV, navigation } from "@/config/navigation"
import { signOut  } from "@/server/session"
import type {SessionInfo} from "@/server/session";
import { toast } from "@/components/toast"
import { errorMessage } from "@/lib/format"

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

function UserMenu({ session }: { session: SessionInfo }) {
  const navigate = useNavigate()
  const logout = async () => {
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
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="border border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent" />}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
              {initials(session.name)}
            </span>
            <span className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-medium">{session.name}</span>
              <span className="truncate text-xs text-sidebar-foreground/70">{session.email}</span>
            </span>
            <ChevronsUpDownIcon className="ml-auto size-4 text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56 p-2" side="top" align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate text-sm font-medium">{session.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {session.role === "owner" ? "Propriétaire" : "Membre"} · {session.organizationName}
                </span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <ThemeToggle />
            <DropdownMenuItem render={<Link to="/settings" />}>
              <SettingsIcon />
              Paramètres
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={logout}>
              <LogOutIcon />
              Se déconnecter
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function AppShell({ session, children }: { session: SessionInfo; children: React.ReactNode }) {
  const { pathname } = useLocation()
  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <Sidebar variant="inset" collapsible="icon">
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
          {[...navigation, ...(session.platformAdmin ? ADMIN_NAV : [])].map((group) => (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.url}>
                    <SidebarMenuButton
                      tooltip={item.title}
                      render={<Link to={item.url} />}
                      isActive={pathname === item.url || pathname.startsWith(`${item.url}/`)}
                    >
                      <item.icon />
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter>
          <UserMenu session={session} />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="size-8" />
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  )
}
