import { Pill } from "@/components/crm/kit"
import { useT } from "@/i18n"
import type { RecurrenceStatus } from "@/lib/recurring"

const TONE = { active: "green", paused: "amber", ended: "neutral" } as const

export function RecurrenceStatusPill({ status }: { status: RecurrenceStatus }) {
  const t = useT()
  return <Pill tone={TONE[status]}>{t(`rec.status.${status}`)}</Pill>
}

/** « Chaque mois », « Chaque trimestre »… */
export function useEvery() {
  const t = useT()
  return (months: number) => t(`rec.every.${months}` as "rec.every.1")
}
