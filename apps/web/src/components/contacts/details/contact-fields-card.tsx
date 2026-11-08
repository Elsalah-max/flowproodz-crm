import { useState } from "react"
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { useAction } from "@/components/crm/kit"
import { useI18n } from "@/i18n"
import { saveContactFields } from "@/server/contacts"

type Row = { key: string; value: string }

/** Informations en plus sur le prospect ou le client : champs libres (budget, besoin, ville…). L'origine est dans la carte voisine. */
export function ContactFieldsCard({ contactId, fields }: { contactId: string; fields: Record<string, string> | null }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [rows, setRows] = useState<Row[] | null>(null)
  const entries = Object.entries(fields ?? {})

  const start = () => setRows(entries.length ? entries.map(([key, value]) => ({ key, value })) : [{ key: "", value: "" }])
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs?.map((r, j) => (j === i ? { ...r, ...patch } : r)) ?? null)
  const save = async () => {
    if (!rows) return
    const data = Object.fromEntries(rows.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.value]))
    if (await run(() => saveContactFields({ data: { id: contactId, fields: data } }), t("cf.saved"))) setRows(null)
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t("cf.title")}</h2>
        {!rows && (
          <Button size="sm" variant="outline" aria-label={t("cf.editAria")} onClick={start}>
            <PencilIcon /> {t("cf.edit")}
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {rows ? (
          <div className="grid gap-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
                <Input aria-label={t("cf.key")} placeholder={t("cf.keyPh")} value={r.key} onChange={(e) => setRow(i, { key: e.target.value })} />
                <Input aria-label={t("cf.value")} placeholder={t("cf.valuePh")} value={r.value} onChange={(e) => setRow(i, { value: e.target.value })} />
                <Button variant="ghost" size="icon-sm" aria-label={t("cf.remove")} onClick={() => setRows((rs) => rs?.filter((_, j) => j !== i) ?? null)}>
                  <Trash2Icon />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setRows((rs) => [...(rs ?? []), { key: "", value: "" }])}>
              <PlusIcon /> {t("cf.addRow")}
            </Button>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setRows(null)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void save()}>
                {t("common.save")}
              </Button>
            </div>
          </div>
        ) : entries.length === 0 ? (
          <p className="text-muted-foreground">{t("cf.empty")}</p>
        ) : (
          <dl className="grid gap-1">
            {entries.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-right font-medium break-words whitespace-pre-wrap">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}
