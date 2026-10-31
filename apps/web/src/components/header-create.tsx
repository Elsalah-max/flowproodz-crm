"use client"

import { Link } from "@tanstack/react-router"
import {
  Building2Icon,
  CalendarPlusIcon,
  HandshakeIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  TargetIcon,
  UserPlusIcon,
} from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Button } from "@workspace/ui/components/button"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"

const ITEMS: { label: TKey; to: "/leads/new" | "/contacts" | "/companies" | "/deals" | "/activities" | "/inbox"; icon: typeof TargetIcon }[] = [
  { label: "header.newLead", to: "/leads/new", icon: TargetIcon },
  { label: "header.newContact", to: "/contacts", icon: UserPlusIcon },
  { label: "header.newCompany", to: "/companies", icon: Building2Icon },
  { label: "header.newDeal", to: "/deals", icon: HandshakeIcon },
  { label: "header.newActivity", to: "/activities", icon: CalendarPlusIcon },
  { label: "header.newConversation", to: "/inbox", icon: MessageSquarePlusIcon },
] 

export function HeaderCreate() {
  const t = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="sm" className="gap-1.5 rounded-full px-4">
            <PlusIcon className="size-4" />
            <span>{t("header.create")}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-56 p-2" sideOffset={6}>
        <DropdownMenuGroup>
          {ITEMS.map((i) => (
            <DropdownMenuItem key={i.to + i.label} className="gap-2" render={<Link to={i.to} />}>
              <i.icon className="size-4" />
              <span>{t(i.label)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
