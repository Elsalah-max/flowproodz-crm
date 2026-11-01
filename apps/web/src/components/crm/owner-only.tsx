import { EmptyState } from "@/components/crm/kit"
import { useT } from "@/i18n"

/** Pages financières (dépenses, résultats) : visibles par le propriétaire seulement. */
export function OwnerOnly() {
  const t = useT()
  return <EmptyState title={t("exp.ownerOnly")} hint={t("exp.ownerOnlyHint")} />
}
