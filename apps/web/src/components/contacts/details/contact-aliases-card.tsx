import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { useAction } from "@/components/crm/kit"
import { formatDateTime } from "@/lib/format"
import { useI18n } from "@/i18n"
import { revokeContactAlias } from "@/server/inbox-attach"
import type { AliasRow } from "@/server/inbox-attach"

/**
 * Associations durables : expéditeurs que les prochains messages rattacheront à cette fiche sans nouvelle vérification.
 * Chacune vient d'un choix humain explicite et se révoque ici ; masquée tant qu'il n'y en a aucune.
 */
export function ContactAliasesCard({ aliases }: { aliases: AliasRow[] }) {
  const { t, tv } = useI18n()
  const { run, busy } = useAction()
  if (aliases.length === 0) return null
  return (
    <Card data-testid="contact-aliases">
      <CardHeader>
        <h2 className="text-sm font-semibold">{t("ct.aliases.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("ct.aliases.hint")}</p>
      </CardHeader>
      <CardContent className="grid gap-2">
        {aliases.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
            <div className="grid">
              <span className="font-medium">
                {tv("channel", a.channel)} · {a.keyLabel}
              </span>
              <span className="text-xs text-muted-foreground">{t("ct.aliases.by", { date: formatDateTime(a.createdAt), name: a.createdByName ?? "—" })}</span>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(() => revokeContactAlias({ data: { id: a.id } }), t("ct.aliases.revoked"))}>
              {t("ct.aliases.revoke")}
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
