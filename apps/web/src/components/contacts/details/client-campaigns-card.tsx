import { useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { ExternalLinkIcon, MegaphoneIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { ConfirmDialog, Pill, useAction } from "@/components/crm/kit"
import { formatDate, formatMoney } from "@/lib/format"
import { useI18n } from "@/i18n"
import { deleteContactCampaign } from "@/server/clients"
import { ClientCampaignSheet, emptyCampaign } from "./client-campaign-sheet"
import type { CampaignDraft } from "./client-campaign-sheet"

type Campaign = {
  id: string
  name: string
  platform: string | null
  budget: string | null
  startDate: string | null
  endDate: string | null
  status: string
  results: string | null
  link: string | null
}

const TONE: Record<string, "neutral" | "blue" | "green"> = { planifiee: "neutral", en_cours: "blue", terminee: "green" }

/** Campagnes publicitaires (agence) ou projets/services menés pour ce client, saisis à la main. */
export function ClientCampaignsCard({ contactId, campaigns }: { contactId: string; campaigns: Campaign[] }) {
  const { t, tv } = useI18n()
  const router = useRouter()
  const { run } = useAction()
  const [sheet, setSheet] = useState<{ open: boolean; draft: CampaignDraft }>({ open: false, draft: emptyCampaign(contactId) })
  const [toDelete, setToDelete] = useState<string | null>(null)

  const edit = (c: Campaign) =>
    setSheet({
      open: true,
      draft: {
        id: c.id,
        contactId,
        name: c.name,
        platform: c.platform ?? "",
        budget: c.budget ?? "",
        startDate: c.startDate ?? "",
        endDate: c.endDate ?? "",
        status: c.status,
        results: c.results ?? "",
        link: c.link ?? "",
      },
    })

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {t("clCamp.title")} <span className="font-normal text-muted-foreground">({campaigns.length})</span>
        </h2>
        <Button size="sm" variant="outline" onClick={() => setSheet({ open: true, draft: emptyCampaign(contactId) })} data-testid="cc-new">
          <PlusIcon /> {t("clCamp.add")}
        </Button>
      </CardHeader>
      <CardContent>
        {campaigns.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("clCamp.empty")}</p>
        ) : (
          <ul className="divide-y" data-testid="cc-list">
            {campaigns.map((c) => (
              <li key={c.id} className="flex flex-col gap-1.5 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <MegaphoneIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="font-medium">{c.name}</span>
                  {c.platform && <Pill tone="neutral">{c.platform}</Pill>}
                  <Pill tone={TONE[c.status] ?? "neutral"}>{tv("campStatus", c.status)}</Pill>
                  <span className="ml-auto flex items-center gap-1">
                    {c.link && (
                      <a href={c.link} target="_blank" rel="noreferrer" aria-label={t("clCamp.open")} className="rounded p-1.5 hover:bg-muted">
                        <ExternalLinkIcon className="size-3.5" />
                      </a>
                    )}
                    <Button variant="ghost" size="icon-sm" aria-label={`${t("ct.edit")} ${c.name}`} onClick={() => edit(c)}>
                      <PencilIcon />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`${t("clCamp.remove")} ${c.name}`} onClick={() => setToDelete(c.id)}>
                      <Trash2Icon />
                    </Button>
                  </span>
                </div>
                <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  {c.budget && <span>{t("clCamp.budget")} : {formatMoney(Number(c.budget))}</span>}
                  {(c.startDate || c.endDate) && (
                    <span>
                      {c.startDate ? formatDate(c.startDate) : "…"} → {c.endDate ? formatDate(c.endDate) : "…"}
                    </span>
                  )}
                </p>
                {c.results && <p className="whitespace-pre-wrap text-muted-foreground">{c.results}</p>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <ClientCampaignSheet open={sheet.open} onOpenChange={(open) => setSheet((s) => ({ ...s, open }))} initial={sheet.draft} onSaved={() => void router.invalidate()} />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t("clCamp.deleteTitle")}
        description={t("clCamp.deleteText")}
        confirmLabel={t("common.delete")}
        onConfirm={async () => {
          if (toDelete && (await run(() => deleteContactCampaign({ data: { id: toDelete } }), t("clCamp.deleted")))) setToDelete(null)
        }}
      />
    </Card>
  )
}
