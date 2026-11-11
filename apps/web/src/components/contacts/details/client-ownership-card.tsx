import { useState } from "react"
import { PencilIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Field, SelectNative, useAction } from "@/components/crm/kit"
import { formatDate } from "@/lib/format"
import { useI18n } from "@/i18n"
import { saveContactOwnership } from "@/server/clients"

type Member = { userId: string; name: string }

/** Responsable chez nous et date de début de la relation, pour un client actif. */
export function ClientOwnershipCard({
  contactId,
  ownerId,
  clientSince,
  members,
}: {
  contactId: string
  ownerId: string | null
  clientSince: string | null
  members: Member[]
}) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [editing, setEditing] = useState<{ ownerId: string; clientSince: string } | null>(null)
  const ownerName = members.find((m) => m.userId === ownerId)?.name

  const save = async () => {
    if (!editing) return
    if (await run(() => saveContactOwnership({ data: { id: contactId, ownerId: editing.ownerId || null, clientSince: editing.clientSince } }), t("clOwner.saved"))) setEditing(null)
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t("clOwner.title")}</h2>
        {!editing && (
          <Button size="sm" variant="outline" aria-label={t("clOwner.editAria")} onClick={() => setEditing({ ownerId: ownerId ?? "", clientSince: clientSince ?? "" })}>
            <PencilIcon /> {t("ct.edit")}
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {editing ? (
          <div className="grid gap-3">
            <Field label={t("clOwner.owner")} htmlFor="co-owner">
              <SelectNative
                id="co-owner"
                value={editing.ownerId}
                onChange={(v) => setEditing((s) => (s ? { ...s, ownerId: v } : s))}
                placeholder={t("kit.noneF")}
                options={members.map((m) => ({ value: m.userId, label: m.name }))}
              />
            </Field>
            <Field label={t("clOwner.since")} htmlFor="co-since">
              <Input id="co-since" type="date" value={editing.clientSince} onChange={(e) => setEditing((s) => (s ? { ...s, clientSince: e.target.value } : s))} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void save()}>
                {t("common.save")}
              </Button>
            </div>
          </div>
        ) : (
          <dl className="grid gap-1.5">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("clOwner.owner")}</dt>
              <dd className="font-medium">{ownerName ?? t("clOwner.noOwner")}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("clOwner.since")}</dt>
              <dd className="font-medium">{clientSince ? formatDate(clientSince) : t("clOwner.noSince")}</dd>
            </div>
          </dl>
        )}
      </CardContent>
    </Card>
  )
}
