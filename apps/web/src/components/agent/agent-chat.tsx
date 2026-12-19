import { useCallback, useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import { Link, useRouter } from "@tanstack/react-router"
import { BotIcon, CheckIcon, ExternalLinkIcon, Loader2Icon, PaperclipIcon, PlusIcon, SendIcon, Trash2Icon, XIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Textarea } from "@workspace/ui/components/textarea"
import { SelectNative } from "@/components/crm/kit"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import { errorMessage, formatDateTime } from "@/lib/format"
import { cancelAgentAction, confirmAgentAction, deleteAgentChat, getAgentChat, sendAgentMessage } from "@/server/agent-chat"
import { uploadAgentDocument } from "@/server/agent"
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from "@/lib/agent-profile"

type ChatSummary = { id: string; title: string; updatedAt: Date | string }
type Detail = Awaited<ReturnType<typeof getAgentChat>>
type Action = Detail["actions"][number]

const SUGGESTIONS = ["agentChat.s1", "agentChat.s2", "agentChat.s3", "agentChat.s4"] as const

/** Discussion avec l'Agent : questions sur le CRM, actions proposées à confirmer. */
export function AgentChat({ chats, keyReady, demo, demoLeft, trained }: { chats: ChatSummary[]; keyReady: boolean; demo: boolean; demoLeft: number; trained: boolean }) {
  const { t } = useI18n()
  const router = useRouter()
  const [chatId, setChatId] = useState<string | null>(chats[0]?.id ?? null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const [deciding, setDeciding] = useState(false)
  const [readFailed, setReadFailed] = useState(false)
  const readVersion = useRef(0)
  const [pendingText, setPendingText] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const uploadInput = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)

  const load = useCallback(async (id: string | null) => {
    const current = ++readVersion.current
    setReadFailed(false)
    if (!id) return setDetail(null)
    try {
      const result = await getAgentChat({ data: { id } })
      if (current === readVersion.current) setDetail(result)
    } catch {
      if (current === readVersion.current) setReadFailed(true)
    }
  }, [])
  useEffect(() => {
    setDetail(null)
    void load(chatId)
    return () => { readVersion.current++ }
  }, [chatId, load])
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [detail, pendingText])

  const send = async (value: string) => {
    const q = value.trim()
    if (!q || sending || deciding || readFailed) return
    setSending(true)
    setPendingText(q)
    setText("")
    try {
      const r = await sendAgentMessage({ data: { chatId: chatId ?? undefined, text: q } })
      if (r.chatId !== chatId) setChatId(r.chatId)
      else await load(r.chatId)
      // Un rafraîchissement échoué après un envoi réussi ne doit pas reproposer le message.
      if (demo || !chatId) void router.invalidate().catch(() => toast.error(t("agentChat.refreshFailed")))
    } catch (e) {
      toast.error(errorMessage(e))
      setText((draft) => draft || q)
    } finally {
      setSending(false)
      setPendingText(null)
    }
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void send(text)
  }

  const upload = async (file: File | undefined) => {
    if (!file || uploading) return
    setUploading(true)
    try {
      if (file.size > MAX_DOCUMENT_BYTES) throw new Error(t("agentChat.attachTooBig"))
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
        reader.onerror = () => reject(new Error(t("agentChat.attachFailed")))
        reader.readAsDataURL(file)
      })
      const mime = file.type || "application/octet-stream"
      if (!(mime in DOCUMENT_TYPES)) throw new Error(t("agentChat.attachFormat"))
      await uploadAgentDocument({ data: { name: file.name, mime, base64 } })
      toast.ok(t("agentChat.attachDone"))
      await router.invalidate()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setUploading(false)
      if (uploadInput.current) uploadInput.current.value = ""
    }
  }

  const decide = async (a: Action, ok: boolean) => {
    if (deciding || sending || readFailed) return
    setDeciding(true)
    try {
      if (ok) {
        const r = await confirmAgentAction({ data: { id: a.id } })
        toast.ok(r.result)
      } else {
        await cancelAgentAction({ data: { id: a.id } })
        toast.ok(t("agentChat.cancelled"))
      }
    } catch (e) {
      toast.error(errorMessage(e))
    }
    await load(chatId)
    setDeciding(false)
  }

  // Les actions s'affichent juste après la réponse de l'Agent qui les a proposées.
  type Item = { kind: "msg"; m: Detail["messages"][number] } | { kind: "action"; a: Action }
  const items: Item[] = []
  if (detail && detail.chat.id === chatId) {
    const actions = [...detail.actions]
    for (const m of detail.messages) {
      items.push({ kind: "msg", m })
      if (m.role === "assistant") {
        const t0 = new Date(m.createdAt).getTime()
        while (actions.length && new Date(actions[0]!.createdAt).getTime() <= t0) items.push({ kind: "action", a: actions.shift()! })
      }
    }
    for (const a of actions) items.push({ kind: "action", a })
  }
  const linkOf = (a: Action) => {
    try {
      return (JSON.parse(a.result ?? "{}") as { link?: string }).link
    } catch {
      return undefined
    }
  }

  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4" data-testid="agent-chat">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setChatId(null)
            setDetail(null)
          }}
          data-testid="agent-new-chat"
          disabled={sending || deciding}
        >
          <PlusIcon /> {t("agentChat.new")}
        </Button>
        {chats.length > 0 && (
          <SelectNative
            ariaLabel={t("agentChat.history")}
            disabled={sending || deciding}
            className="w-64 max-w-full"
            value={chatId ?? ""}
            placeholder={t("agentChat.history")}
            options={chats.map((c) => ({ value: c.id, label: c.title }))}
            onChange={(v) => setChatId(v || null)}
          />
        )}
        {chatId && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("agentChat.delete")}
            disabled={sending || deciding}
            onClick={async () => {
              await deleteAgentChat({ data: { id: chatId } })
              setChatId(null)
              setDetail(null)
              await router.invalidate()
            }}
          >
            <Trash2Icon />
          </Button>
        )}
        {demo && <span className="ml-auto text-xs text-muted-foreground" data-testid="agent-demo-left">{t("agentChat.demoLeft", { n: demoLeft })}</span>}
      </div>

      {!keyReady && (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200" data-testid="agent-nokey">
          {t("agentChat.noKey")}
        </p>
      )}
      {!trained && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">
          {t("agentChat.notTrained")}{" "}
          <Link to="/agent" search={{ vue: "former" }} className="font-medium underline">
            {t("agentChat.train")}
          </Link>
        </p>
      )}

      {readFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3 text-sm">
          <span>{t("agentChat.refreshFailed")}</span>
          <Button size="sm" variant="outline" onClick={() => void load(chatId)}>{t("common.retry")}</Button>
        </div>
      )}
      <div className="grid max-h-[60vh] min-h-64 content-start gap-3 overflow-y-auto rounded-lg bg-muted/30 p-3" role="log" aria-label="Agent">
        {items.length === 0 && !pendingText && !readFailed && (!chatId || detail?.chat.id === chatId) && (
          <div className="grid gap-3 py-6 text-center">
            <BotIcon className="mx-auto size-8 text-primary" />
            <p className="text-sm text-muted-foreground">{t("agentChat.empty")}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((k) => (
                <Button key={k} size="sm" variant="outline" className="h-auto whitespace-normal py-1.5" onClick={() => void send(t(k))} disabled={sending}>
                  {t(k)}
                </Button>
              ))}
            </div>
          </div>
        )}
        {items.map((it) =>
          it.kind === "msg" ? (
            <div
              key={it.m.id}
              data-testid={`agent-msg-${it.m.role}`}
              className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${it.m.role === "user" ? "ml-auto bg-primary/10" : "mr-auto border bg-card"}`}
            >
              {it.m.role === "assistant" && (
                <p className="mb-1 flex items-center gap-1 text-xs font-medium text-primary">
                  <BotIcon className="size-3.5" /> Agent
                </p>
              )}
              <p className="whitespace-pre-wrap">{it.m.content}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{formatDateTime(it.m.createdAt)}</p>
            </div>
          ) : (
            <div key={it.a.id} data-testid="agent-action" data-status={it.a.status} className="mr-auto grid w-full max-w-[90%] gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-sm">
              <p className="font-medium">{it.a.summary}</p>
              {it.a.status === "pending" ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={deciding || sending || readFailed} onClick={() => void decide(it.a, true)} data-testid="agent-confirm">
                    <CheckIcon /> {t("agentChat.confirm")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={deciding || sending || readFailed} onClick={() => void decide(it.a, false)}>
                    <XIcon /> {t("agentChat.cancel")}
                  </Button>
                </div>
              ) : (
                <p className={`flex flex-wrap items-center gap-2 text-xs ${it.a.status === "done" ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}`}>
                  {t(`agentChat.status.${it.a.status === "done" ? "done" : it.a.status === "failed" ? "failed" : "cancelled"}`)}
                  {it.a.status === "done" && linkOf(it.a) && (
                    <a href={linkOf(it.a)} className="inline-flex items-center gap-1 font-medium underline">
                      {t("agentChat.open")} <ExternalLinkIcon className="size-3" />
                    </a>
                  )}
                </p>
              )}
            </div>
          ),
        )}
        {pendingText && (
          <>
            <div className="ml-auto max-w-[90%] rounded-lg bg-primary/10 px-3 py-2 text-sm">
              <p className="whitespace-pre-wrap">{pendingText}</p>
            </div>
            <p className="mr-auto flex items-center gap-2 text-sm text-muted-foreground" data-testid="agent-thinking">
              <Loader2Icon className="size-4 animate-spin" /> {t("agentChat.thinking")}
            </p>
          </>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={onSubmit} className="flex gap-2">
        <input ref={uploadInput} type="file" accept={Object.keys(DOCUMENT_TYPES).join(",")} className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
        <Button type="button" variant="outline" disabled={sending || uploading || demo} aria-label={t("agentChat.attach")} title={t("agentChat.attachHint")} onClick={() => uploadInput.current?.click()}>
          {uploading ? <Loader2Icon className="animate-spin" /> : <PaperclipIcon />}
        </Button>
        <Textarea
          aria-label={t("agentChat.ask")}
          placeholder={t("agentChat.placeholder")}
          rows={2}
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              void send(text)
            }
          }}
          data-testid="agent-input"
        />
        <Button type="submit" disabled={sending || deciding || readFailed || !text.trim()} aria-label={t("agentChat.send")}>
          <SendIcon />
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">{t("agentChat.attachHint")}</p>
      <p className="text-xs text-muted-foreground">{t("agentChat.footer")}</p>
    </section>
  )
}
