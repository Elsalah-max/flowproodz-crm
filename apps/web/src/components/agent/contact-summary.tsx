import { useState } from "react"
import { useRouteContext } from "@tanstack/react-router"
import { BotIcon, Loader2Icon, XIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import { errorMessage } from "@/lib/format"
import { summarizeContact } from "@/server/agent-contact"

/** Bouton « Résumer » de la fiche contact (pack Agent) et le résumé affiché. */
export function useContactSummary(contactId: string) {
  const { t, lang } = useI18n()
  const session = useRouteContext({ from: "/_app", select: (c) => c.session })
  const available = session.plan === "ia" || session.demo
  const [summary, setSummary] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      setSummary((await summarizeContact({ data: { contactId, lang } })).summary)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const button = available ? (
    <Button variant="outline" disabled={busy} onClick={() => void run()} data-testid="ct-agent-summary">
      {busy ? <Loader2Icon className="animate-spin" /> : <BotIcon />} {busy ? t("agentContact.working") : t("agentContact.summarize")}
    </Button>
  ) : null
  const card = summary ? (
    <section className="grid gap-2 rounded-xl border border-primary/40 bg-primary/5 p-4" data-testid="ct-summary">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-primary">
          <BotIcon className="size-4" /> {t("agentContact.title")}
        </p>
        <Button variant="ghost" size="icon-sm" aria-label={t("agentContact.close")} onClick={() => setSummary(null)}>
          <XIcon />
        </Button>
      </div>
      <p className="whitespace-pre-wrap text-sm">{summary}</p>
    </section>
  ) : null
  return { button, card }
}
