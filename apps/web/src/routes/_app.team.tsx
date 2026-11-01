import { useState  } from "react"
import type {FormEvent} from "react";
import { createFileRoute } from "@tanstack/react-router"
import { KeyRoundIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { ConfirmDialog, Field, PageHeader, Pill, SelectNative, useAction } from "@/components/crm/kit"
import { formatDate } from "@/lib/format"
import { addMember, listMembers, removeMember, resetMemberPassword  } from "@/server/team"
import type {TeamMember} from "@/server/team";
import { useI18n, useT } from "@/i18n"

export const Route = createFileRoute("/_app/team")({
  loader: () => listMembers(),
  component: TeamPage,
})

function TeamPage() {
  const members = Route.useLoaderData()
  const { t, tp } = useI18n()
  const { session } = Route.useRouteContext()
  const isOwner = session.role === "owner"
  const [adding, setAdding] = useState(false)
  const [toRemove, setToRemove] = useState<TeamMember | null>(null)
  const [toReset, setToReset] = useState<TeamMember | null>(null)
  const { run } = useAction()

  return (
    <div className="grid gap-4">
      <PageHeader
        title={t("team.title")}
        description={tp("team.count", members.length)}
        actions={
          isOwner && (
            <Button onClick={() => setAdding(true)}>
              <PlusIcon /> {t("team.add")}
            </Button>
          )
        }
      />
      <ul className="divide-y rounded-xl border bg-card">
        {members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
            <span className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-semibold">
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {m.name} {m.userId === session.userId && <span className="text-muted-foreground">{t("team.you")}</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">{m.email}</p>
            </div>
            <Pill tone={m.role === "owner" ? "violet" : "neutral"}>{m.role === "owner" ? t("user.owner") : t("user.member")}</Pill>
            <span className="text-xs text-muted-foreground">{t("team.since", { date: formatDate(m.createdAt) })}</span>
            {isOwner && m.userId !== session.userId && (
              <div className="flex gap-1">
                <Button variant="ghost" size="icon-sm" aria-label={t("team.resetAria", { name: m.name })} onClick={() => setToReset(m)}>
                  <KeyRoundIcon />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={t("team.removeAria", { name: m.name })} onClick={() => setToRemove(m)}>
                  <Trash2Icon />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <AddMemberSheet open={adding} onOpenChange={setAdding} />
      <ResetPasswordSheet member={toReset} onClose={() => setToReset(null)} />
      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={t("team.removeTitle")}
        description={toRemove ? t("team.removeText", { name: toRemove.name }) : ""}
        confirmLabel={t("team.remove")}
        onConfirm={async () => {
          if (toRemove) await run(() => removeMember({ data: { userId: toRemove.userId } }), t("team.removed"))
        }}
      />
    </div>
  )
}

function AddMemberSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT()
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "member" })
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(
      () => addMember({ data: { ...form, role: form.role as "owner" | "member" } }),
      t("team.added"),
    )
    if (ok) {
      setForm({ name: "", email: "", password: "", role: "member" })
      onOpenChange(false)
    }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{t("team.add")}</SheetTitle>
            <SheetDescription>{t("team.addHint")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 px-4">
            <Field label={t("team.f.name")} htmlFor="m-name">
              <Input id="m-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label={t("team.f.email")} htmlFor="m-email">
              <Input id="m-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label={t("team.f.password")} htmlFor="m-pass">
              <Input id="m-pass" type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <Field label={t("team.f.role")} htmlFor="m-role">
              <SelectNative
                id="m-role"
                value={form.role}
                onChange={(v) => setForm({ ...form, role: v })}
                options={[
                  { value: "member", label: t("user.member") },
                  { value: "owner", label: t("user.owner") },
                ]}
              />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("team.adding") : t("team.addSubmit")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

function ResetPasswordSheet({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const t = useT()
  const [password, setPassword] = useState("")
  const { run, busy } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!member) return
    const ok = await run(() => resetMemberPassword({ data: { userId: member.userId, password } }), t("team.resetDone"))
    if (ok) {
      setPassword("")
      onClose()
    }
  }
  return (
    <Sheet open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{t("team.resetTitle")}</SheetTitle>
            <SheetDescription>{member ? t("team.resetFor", { name: member.name }) : ""}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 px-4">
            <Field label={t("team.f.newPassword")} htmlFor="r-pass">
              <Input id="r-pass" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("kit.saving") : t("team.reset")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
