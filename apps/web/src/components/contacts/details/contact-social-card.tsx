import { useState } from "react"
import type { FormEvent } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { Building2Icon, GlobeIcon, MegaphoneIcon, MessageCircleIcon, PencilIcon } from "lucide-react"
import { FaFacebookF, FaInstagram, FaLinkedinIn, FaTiktok, FaXTwitter } from "react-icons/fa6"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Field, SelectNative, useAction } from "@/components/crm/kit"
import { useT } from "@/i18n"
import { LEAD_SOURCES } from "@/lib/marketing"
import { normalizePhone, whatsappUrl } from "@/lib/whatsapp"
import { saveContactMarketing } from "@/server/contacts"

type Links = {
  website: string | null
  linkedin: string | null
  facebook: string | null
  instagram: string | null
  twitter: string | null
  tiktok: string | null
}

const SOCIALS = [
  { key: "linkedin", label: "LinkedIn", icon: FaLinkedinIn },
  { key: "facebook", label: "Facebook", icon: FaFacebookF },
  { key: "instagram", label: "Instagram", icon: FaInstagram },
  { key: "twitter", label: "X (Twitter)", icon: FaXTwitter },
  { key: "tiktok", label: "TikTok", icon: FaTiktok },
  { key: "website", label: "Site web", icon: GlobeIcon },
] as const

type ContactLike = Links & { id: string; name: string; company?: string; phone?: string; source: string | null; campaign: string | null }

export function ContactSocialCard({ contact, onChanged }: { contact: ContactLike; onChanged: () => void }) {
  const t = useT()
  const { session } = useRouteContext({ from: "/_app" })
  const [open, setOpen] = useState(false)
  const wa = normalizePhone(contact.phone, session.currency)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <Building2Icon className="size-4 text-muted-foreground" />
          <p className="text-sm font-semibold">{t("cs.title")}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          <PencilIcon /> {t("cs.edit")}
        </Button>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div>
          <p className="text-xs text-muted-foreground">{t("cs.company")}</p>
          <p className="text-sm font-medium">{contact.company || t("cs.noCompany")}</p>
        </div>

        <div>
          <p className="mb-1 text-xs text-muted-foreground">{t("cs.origin")}</p>
          {contact.source ? (
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <MegaphoneIcon className="size-3.5 text-primary" />
              {contact.source}
              {contact.campaign && <span className="font-normal text-muted-foreground">· {contact.campaign}</span>}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{t("cs.noOrigin")}</p>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">{t("cs.links")}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {SOCIALS.map(({ key, label, icon: Icon }) => {
              const url = contact[key]
              return url ? (
                <a key={key} href={url} target="_blank" rel="noopener noreferrer" aria-label={label} className={buttonVariants({ variant: "outline", size: "icon", className: "size-8" })}>
                  <Icon className="size-3.5" />
                </a>
              ) : (
                <Button key={key} variant="outline" size="icon" className="size-8 opacity-40" aria-label={`${label} — ${t("cs.notSet")}`} onClick={() => setOpen(true)}>
                  <Icon className="size-3.5" />
                </Button>
              )
            })}
            {wa && (
              <a href={whatsappUrl(wa, "")} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" className={buttonVariants({ variant: "outline", size: "icon", className: "size-8 text-emerald-600" })}>
                <MessageCircleIcon className="size-4" />
              </a>
            )}
          </div>
        </div>
      </CardContent>
      <SocialDialog open={open} onOpenChange={setOpen} contact={contact} onSaved={onChanged} />
    </Card>
  )
}

function SocialDialog({ open, onOpenChange, contact, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; contact: ContactLike; onSaved: () => void }) {
  const t = useT()
  const { run, busy } = useAction()
  const [f, setF] = useState({
    source: contact.source ?? "",
    campaign: contact.campaign ?? "",
    website: contact.website ?? "",
    linkedin: contact.linkedin ?? "",
    facebook: contact.facebook ?? "",
    instagram: contact.instagram ?? "",
    twitter: contact.twitter ?? "",
    tiktok: contact.tiktok ?? "",
  })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(() => saveContactMarketing({ data: { id: contact.id, ...f } }), t("cs.saved"))
    if (ok) {
      onOpenChange(false)
      onSaved()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-3">
          <DialogHeader>
            <DialogTitle>{t("cs.dialogTitle", { name: contact.name })}</DialogTitle>
            <DialogDescription>{t("cs.dialogHint")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("cs.source")} htmlFor="cs-source">
              <SelectNative id="cs-source" value={f.source} onChange={(v) => setF((x) => ({ ...x, source: v }))} placeholder={t("cs.noOrigin")} options={LEAD_SOURCES.map((s) => ({ value: s, label: s }))} />
            </Field>
            <Field label={t("cs.campaign")} htmlFor="cs-campaign">
              <Input id="cs-campaign" value={f.campaign} onChange={set("campaign")} />
            </Field>
          </div>
          {SOCIALS.map(({ key, label }) => (
            <Field key={key} label={label} htmlFor={`cs-${key}`}>
              <Input id={`cs-${key}`} inputMode="url" value={f[key]} onChange={set(key)} placeholder="https://" />
            </Field>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
