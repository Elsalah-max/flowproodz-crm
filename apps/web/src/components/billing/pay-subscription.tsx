import { useEffect, useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { CreditCardIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { toast } from "@/components/toast"
import { useT } from "@/i18n"
import { errorMessage, formatMoneyExact } from "@/lib/format"
import { getSubscriptionPayInfo, paySubscriptionOnline } from "@/server/konnect"

type Info = Awaited<ReturnType<typeof getSubscriptionPayInfo>>

/** « Payer mon abonnement en ligne » (propriétaire de l'espace, si Flowproodz a activé Konnect et fixé le prix). */
export function PaySubscriptionButton({ size = "sm" }: { size?: "sm" | "default" | "lg" }) {
  const t = useT()
  const router = useRouter()
  const [info, setInfo] = useState<Info>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    getSubscriptionPayInfo()
      .then(async (i) => {
        setInfo(i)
        // Paiement confirmé à l'instant : l'accès est rouvert, on recharge la session.
        if (i?.settled) {
          toast.ok(t("paySub.done"))
          await router.invalidate()
        }
      })
      .catch(() => {})
  }, [])
  if (!info || !info.months) return null
  return (
    <Button
      size={size}
      disabled={busy}
      data-testid="pay-subscription"
      onClick={async () => {
        setBusy(true)
        try {
          window.location.href = (await paySubscriptionOnline()).payUrl
        } catch (e) {
          toast.error(errorMessage(e))
          setBusy(false)
        }
      }}
    >
      <CreditCardIcon /> {busy ? t("pay.redirect") : t("paySub.cta", { amount: formatMoneyExact(info.amount, info.currency), months: info.months })}
    </Button>
  )
}
