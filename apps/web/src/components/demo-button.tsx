import { useState } from "react"
import { PlayIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import type { ComponentProps } from "react"
import { toast } from "@/components/toast"
import { useT } from "@/i18n"
import { errorMessage } from "@/lib/format"
import { startDemo } from "@/server/demo-start"

/** Crée un espace de démonstration rempli (24 h) et y entre directement. */
export function DemoButton({ label, ...props }: { label?: string } & Omit<ComponentProps<typeof Button>, "onClick">) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      type="button"
      {...props}
      disabled={busy}
      data-testid="demo-start"
      onClick={async () => {
        setBusy(true)
        try {
          await startDemo()
          window.location.href = "/dashboard"
        } catch (e) {
          toast.error(errorMessage(e))
          setBusy(false)
        }
      }}
    >
      <PlayIcon className="size-4" />
      {busy ? t("demo.preparing") : (label ?? t("demo.try"))}
    </Button>
  )
}
