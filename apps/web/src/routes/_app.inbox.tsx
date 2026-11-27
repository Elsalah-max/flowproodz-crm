import { useEffect, useState  } from "react"
import type {FormEvent} from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { BotIcon, CheckCheckIcon, LinkIcon, MailIcon, MessageCircleIcon, PauseIcon, PlayIcon, PlusIcon, RotateCcwIcon, SendIcon, SparklesIcon, StickyNoteIcon, XIcon } from "lucide-react"
import { z } from "zod"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Textarea } from "@workspace/ui/components/textarea"
import { EmptyState, Field, PageHeader, Pill, SelectNative, useAction } from "@/components/crm/kit"
import { errorMessage, formatDateTime, fullName } from "@/lib/format"
import {
  CONVERSATION_CHANNELS,
  CONVERSATION_PRIORITIES,
  createConversation,
  getConversation,
  listConversations,
  postMessage,
  updateConversation,
} from "@/server/inbox"
import type { REPLY_MODES } from "@/server/inbox"
import { normalizePhone, whatsappUrl } from "@/lib/whatsapp"
import { listContacts } from "@/server/contacts"
import { attachConversationToContact, countUnmatchedConversations, getUnmatchedHelp, searchContactsToAttach } from "@/server/inbox-attach"
import type { ContactChoice } from "@/server/inbox-attach"
import { listMembers } from "@/server/team"
import { useI18n } from "@/i18n"
import { toast } from "@/components/toast"
import { resolveAgentReply, setConversationAgent, suggestAgentReply } from "@/server/agent-inbox"


export const Route = createFileRoute("/_app/inbox")({
  validateSearch: z.object({ statut: z.enum(["open", "resolved"]).optional().catch(undefined), id: z.string().optional(), vue: z.enum(["rapprocher"]).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ statut: search.statut, id: search.id, vue: search.vue }),
  loader: async ({ deps }) => {
    const [all, contacts, members, unmatchedCount] = await Promise.all([
      listConversations({ data: { status: deps.statut } }),
      listContacts({}),
      listMembers(),
      countUnmatchedConversations(),
    ])
    // Vue « À rapprocher » : seulement les conversations sans fiche créées par un rapprochement ambigu.
    const conversations = deps.vue === "rapprocher" ? all.filter((c) => c.unmatched) : all
    const selectedId = deps.id ?? conversations[0]?.id
    const detail = selectedId ? await getConversation({ data: { id: selectedId } }).catch(() => null) : null
    const help = detail?.unmatched ? await getUnmatchedHelp({ data: { conversationId: detail.conversation.id } }).catch(() => null) : null
    return { conversations, detail, contacts: contacts.map((c) => ({ id: c.id, name: fullName(c) })), members, unmatchedCount, help }
  },
  component: InboxPage,
})

function InboxPage() {
  const { conversations, detail, contacts, members, unmatchedCount, help } = Route.useLoaderData()
  const { t, tv } = useI18n()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [creating, setCreating] = useState(false)
  const [reply, setReply] = useState("")
  // Réponse proposée par l'Agent reprise dans le champ : marquée « utilisée » à l'envoi.
  const [usedSuggestion, setUsedSuggestion] = useState<string | null>(null)
  /** Fiches de la bibliothèque qui partiront avec la réponse validée (codes proposés par l'Agent). */
  const [draftMedia, setDraftMedia] = useState<string[]>([])
  const [thinking, setThinking] = useState(false)
  const { run, busy } = useAction()
  const conv = detail?.conversation
  const person = detail?.contact ?? null
  const waPhone = person?.phone ? normalizePhone(person.phone, detail?.currency ?? "TND") : null
  const social = conv?.channel === "Messenger" || conv?.channel === "Instagram"
  const defaultMode = (): Mode =>
    social && detail?.socialReady ? "social" : conv?.channel === "WhatsApp" && waPhone ? "whatsapp" : conv?.channel === "E-mail" && person?.email ? "email" : "note"
  const [mode, setMode] = useState<Mode>(defaultMode)
  useEffect(() => {
    setMode(defaultMode())
    setUsedSuggestion(null)
  }, [conv?.id])

  const agent = detail?.agent
  const suggest = async () => {
    if (!conv) return
    setThinking(true)
    try {
      const r = await suggestAgentReply({ data: { conversationId: conv.id } })
      if (r.handoff) toast.error(t("agentInbox.handoff", { reason: r.reason || "—" }))
      else {
        setReply(r.reply)
        setUsedSuggestion(null)
      }
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setThinking(false)
    }
  }

  const emailBlocked = mode === "email" && (!detail?.emailReady || !person?.email)
  const waBlocked = (mode === "whatsapp" && !waPhone) || (mode === "social" && !detail?.socialReady)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!conv || !reply.trim() || emailBlocked || waBlocked) return
    // Sans numéro WhatsApp Business connecté : WhatsApp s'ouvre tout de suite (sinon le navigateur bloque la fenêtre).
    const waApi = !!detail?.whatsappApi
    if (mode === "whatsapp" && waPhone && !waApi) window.open(whatsappUrl(waPhone, reply), "_blank", "noopener")
    const toastText =
      mode === "email"
        ? t("inbox.sentEmail", { to: person?.email ?? "" })
        : mode === "whatsapp"
          ? waApi
            ? t("inbox.sentWaApi")
            : t("inbox.sentWa")
          : mode === "social"
            ? t("inbox.sentSocial", { channel: conv.channel })
            : t("inbox.noteAdded")
    const ok = await run(async () => {
      if (usedSuggestion && mode !== "note") await resolveAgentReply({ data: { id: usedSuggestion, used: true } })
      await postMessage({ data: { conversationId: conv.id, content: reply, mode, sentTo: mode === "whatsapp" ? (waPhone ?? undefined) : undefined, mediaCodes: mode === "whatsapp" && waApi && draftMedia.length ? draftMedia : undefined } })
    }, toastText)
    if (ok) {
      setReply("")
      setUsedSuggestion(null)
      setDraftMedia([])
    }
  }

  return (
    <div className="grid gap-4">
      <PageHeader
        title={t("inbox.title")}
        description={t("inbox.subtitle")}
        actions={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon /> {t("inbox.new")}
          </Button>
        }
      />

      <div className="flex gap-1">
        {([undefined, "open", "resolved"] as const).map((s) => (
          <Button
            key={s ?? "all"}
            variant={!search.vue && search.statut === s ? "secondary" : "ghost"}
            size="sm"
            onClick={() => void navigate({ search: { statut: s } })}
          >
            {s === "open" ? t("inbox.filter.open") : s === "resolved" ? t("inbox.filter.resolved") : t("inbox.filter.all")}
          </Button>
        ))}
        <Button variant={search.vue === "rapprocher" ? "secondary" : "ghost"} size="sm" data-testid="inbox-unmatched-tab" onClick={() => void navigate({ search: { vue: "rapprocher" } })}>
          {t("inbox.unmatched.tab", { n: unmatchedCount })}
        </Button>
      </div>

      {conversations.length === 0 ? (
        <EmptyState title={t("inbox.empty")} hint={t("inbox.emptyHint")} />
      ) : (
        <div className="grid min-h-96 gap-4 lg:grid-cols-[320px_1fr]">
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {conversations.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => void navigate({ search: (s) => ({ ...s, id: c.id }) })}
                  className={`grid w-full gap-0.5 px-4 py-3 text-left text-sm hover:bg-muted/50 ${conv?.id === c.id ? "bg-muted" : ""}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{c.subject}</span>
                    {c.unmatched ? <Pill tone="amber">{t("inbox.unmatched.pill")}</Pill> : c.status === "resolved" && <Pill tone="green">{t("inbox.resolvedPill")}</Pill>}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[c.contactName, c.channel && tv("channel", c.channel)].filter(Boolean).join(" · ")}
                  </span>
                  {c.lastMessage && <span className="truncate text-xs text-muted-foreground">{c.lastMessage}</span>}
                </button>
              </li>
            ))}
          </ul>

          {detail && conv ? (
            <section className="flex min-h-0 flex-col rounded-xl border bg-card">
              <header className="flex flex-wrap items-center gap-2 border-b p-3">
                <h2 className="mr-auto font-medium">{conv.subject}</h2>
                <SelectNative
                  ariaLabel={t("inbox.priority")}
                  className="w-32"
                  value={conv.priority}
                  options={CONVERSATION_PRIORITIES.map((p) => ({ value: p, label: t("inbox.priorityLabel", { level: tv("priority", p).toLowerCase() }) }))}
                  onChange={(v) =>
                    run(() => updateConversation({ data: { id: conv.id, priority: v as (typeof CONVERSATION_PRIORITIES)[number] } }))
                  }
                />
                <SelectNative
                  ariaLabel={t("inbox.assigned")}
                  className="w-40"
                  value={conv.assignedTo ?? ""}
                  placeholder={t("inbox.unassigned")}
                  options={members.map((m) => ({ value: m.userId, label: m.name }))}
                  onChange={(v) => run(() => updateConversation({ data: { id: conv.id, assignedTo: v || null } }))}
                />
                {conv.status === "open" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => run(() => updateConversation({ data: { id: conv.id, status: "resolved" } }), t("inbox.resolvedToast"))}
                  >
                    <CheckCheckIcon /> {t("inbox.resolve")}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => run(() => updateConversation({ data: { id: conv.id, status: "open" } }), t("inbox.reopenedToast"))}
                  >
                    <RotateCcwIcon /> {t("inbox.reopen")}
                  </Button>
                )}
              </header>
              {detail.unmatched && <UnmatchedPanel conversationId={conv.id} help={help} />}
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {detail.messages.map((m) => (
                  <div
                    key={m.id}
                    data-testid="inbox-msg"
                    className={`max-w-[85%] rounded-lg p-3 text-sm ${m.fromCustomer ? "mr-auto bg-muted/60" : m.delivery ? "ml-auto bg-primary/10" : "ml-auto border border-dashed bg-amber-50/60 dark:bg-amber-950/20"}`}
                  >
                    <p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                      {m.byAgent && <BotIcon className="size-3.5 text-primary" aria-label={t("agentInbox.byAgent")} />}
                      {m.byAgent ? t("agentInbox.byAgent") : m.authorName || "—"} · {formatDateTime(m.createdAt)}
                    </p>
                    <p className="whitespace-pre-wrap">{m.content}</p>
                    {!m.fromCustomer && (
                      <p className="mt-1 text-xs text-muted-foreground" data-testid="inbox-delivery">
                        {m.delivery === "email"
                          ? t("inbox.d.email", { to: m.sentTo ?? "" })
                          : m.delivery === "messenger" || m.delivery === "instagram"
                            ? t("inbox.d.social", { channel: m.delivery === "messenger" ? "Messenger" : "Instagram" })
                            : m.delivery === "whatsapp"
                            ? m.deliveryStatus
                              ? t("inbox.d.waStatus", { status: t(`inbox.wa.${m.deliveryStatus as "sent"}`) })
                              : t("inbox.d.wa")
                            : t("inbox.d.note")}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              <form onSubmit={send} className="grid gap-2 border-t p-3">
                {agent?.available && !detail.unmatched && agent.pendingReply && usedSuggestion !== agent.pendingReply.id && (
                  <div className="grid gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm" data-testid="agent-proposal">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
                      <BotIcon className="size-4" /> {t("agentInbox.proposal")}
                    </p>
                    <p className="whitespace-pre-wrap">{agent.pendingReply.text}</p>
                    {agent.pendingReply.media.length > 0 && (
                      <p className="text-xs text-muted-foreground" data-testid="agent-proposal-media">
                        📎 {t("agentInbox.withFiles", { codes: agent.pendingReply.media.join(", ") })}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        data-testid="agent-use"
                        onClick={() => {
                          setReply(agent.pendingReply!.text)
                          setUsedSuggestion(agent.pendingReply!.id)
                          setDraftMedia(agent.pendingReply!.media)
                        }}
                      >
                        {t("agentInbox.use")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => run(() => resolveAgentReply({ data: { id: agent.pendingReply!.id, used: false } }), t("agentInbox.ignored"))}
                      >
                        <XIcon /> {t("agentInbox.ignore")}
                      </Button>
                    </div>
                  </div>
                )}
                {draftMedia.length > 0 && mode === "whatsapp" && detail?.whatsappApi && (
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="draft-media">
                    📎 {t("agentInbox.willSend", { codes: draftMedia.join(", ") })}
                    <button type="button" className="underline" onClick={() => setDraftMedia([])}>
                      {t("agentInbox.removeFiles")}
                    </button>
                  </p>
                )}
                {agent?.available && !detail.unmatched && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={thinking} onClick={() => void suggest()} data-testid="agent-suggest">
                      <SparklesIcon /> {thinking ? t("agentInbox.thinking") : t("agentInbox.suggest")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-testid="agent-pause"
                      onClick={() =>
                        run(
                          () => setConversationAgent({ data: { conversationId: conv.id, paused: !agent.paused } }),
                          agent.paused ? t("agentInbox.resumed") : t("agentInbox.paused"),
                        )
                      }
                    >
                      {agent.paused ? <PlayIcon /> : <PauseIcon />} {agent.paused ? t("agentInbox.resume") : t("agentInbox.pause")}
                    </Button>
                    {agent.paused && <span className="text-xs text-muted-foreground">{t("agentInbox.pausedHint")}</span>}
                  </div>
                )}
                <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("inbox.mode")}>
                  {(
                    [
                      ...(social ? ([["social", MessageCircleIcon, conv.channel]] as const) : []),
                      ["email", MailIcon, t("inbox.mode.email")],
                      ["whatsapp", MessageCircleIcon, t("inbox.mode.wa")],
                      ["note", StickyNoteIcon, t("inbox.mode.note")],
                    ] as const
                  ).map(([value, Icon, label]) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      role="radio"
                      aria-checked={mode === value}
                      variant={mode === value ? "secondary" : "ghost"}
                      onClick={() => setMode(value)}
                    >
                      <Icon /> {label}
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground" data-testid="inbox-mode-hint">
                  {mode === "email" ? (
                    !detail.emailReady ? (
                      <>
                        {t("inbox.h.noMail")}{" "}
                        <Link to="/integrations" className="underline">
                          {t("inbox.h.noMailLink")}
                        </Link>
                      </>
                    ) : !person?.email ? (
                      t(person ? "inbox.h.noContactEmail" : "inbox.h.noContact")
                    ) : (
                      t("inbox.h.email", { to: person.email })
                    )
                  ) : mode === "social" ? (
                    detail.socialReady ? t("inbox.h.social", { channel: conv.channel }) : t("inbox.h.socialOff", { channel: conv.channel })
                  ) : mode === "whatsapp" ? (
                    waPhone ? (detail.whatsappApi ? t("inbox.h.waApi") : t("inbox.h.wa")) : t(person ? "inbox.h.noPhone" : "inbox.h.noContact")
                  ) : (
                    t("inbox.h.note")
                  )}
                </p>
                <div className="flex gap-2">
                  <Textarea
                    aria-label={t("inbox.message")}
                    rows={2}
                    value={reply}
                    placeholder={mode === "note" ? t("inbox.notePh") : t("inbox.messagePh")}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <Button type="submit" disabled={busy || !reply.trim() || emailBlocked || waBlocked}>
                    <SendIcon />{" "}
                    {mode === "email"
                      ? t("inbox.send.email")
                      : mode === "whatsapp"
                        ? detail.whatsappApi
                          ? t("inbox.send.waApi")
                          : t("inbox.send.wa")
                        : mode === "social"
                          ? t("inbox.send.social", { channel: conv.channel })
                          : t("inbox.send.note")}
                  </Button>
                </div>
              </form>
            </section>
          ) : (
            <EmptyState title={t("inbox.select")} />
          )}
        </div>
      )}

      <NewConversationSheet
        open={creating}
        onOpenChange={setCreating}
        contacts={contacts}
        onCreated={(id) => void navigate({ search: (s) => ({ ...s, id }) })}
      />
    </div>
  )
}

type Mode = (typeof REPLY_MODES)[number]

const BLANK_CONVERSATION = { subject: "", channel: "Interne", contactId: "", content: "", sendEmail: true }

function NewConversationSheet({
  open,
  onOpenChange,
  contacts,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  contacts: { id: string; name: string }[]
  onCreated: (id: string) => void
}) {
  const { t, tv } = useI18n()
  const [form, setForm] = useState(BLANK_CONVERSATION)
  const { run, busy } = useAction()
  useEffect(() => {
    if (open) setForm(BLANK_CONVERSATION)
  }, [open])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    let id = ""
    const ok = await run(async () => {
      const res = await createConversation({
        data: {
          subject: form.subject,
          channel: form.channel as (typeof CONVERSATION_CHANNELS)[number],
          contactId: form.contactId || null,
          content: form.content,
          sendEmail: form.channel === "E-mail" && form.sendEmail,
        },
      })
      id = res.id
    }, form.channel === "E-mail" && form.sendEmail ? t("inbox.createdSent") : t("inbox.created"))
    if (ok) {
      onOpenChange(false)
      onCreated(id)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{t("inbox.new")}</SheetTitle>
            <SheetDescription>{t("inbox.newHint")}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-4">
            <Field label={t("inbox.f.subject")} htmlFor="i-subject">
              <Input id="i-subject" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
            </Field>
            <Field label={t("inbox.f.channel")} htmlFor="i-channel">
              <SelectNative
                id="i-channel"
                value={form.channel}
                onChange={(v) => setForm({ ...form, channel: v })}
                options={CONVERSATION_CHANNELS.map((c) => ({ value: c, label: tv("channel", c) }))}
              />
            </Field>
            <Field label={t("inbox.f.contact")} htmlFor="i-contact">
              <SelectNative
                id="i-contact"
                value={form.contactId}
                onChange={(v) => setForm({ ...form, contactId: v })}
                placeholder={t("kit.none")}
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
              />
            </Field>
            <Field label={t("inbox.f.first")} htmlFor="i-content">
              <Textarea id="i-content" required rows={5} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
            </Field>
            {form.channel === "E-mail" && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  id="i-send"
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={form.sendEmail}
                  onChange={(e) => setForm({ ...form, sendEmail: e.target.checked })}
                />
                <span>{t("inbox.f.sendEmail")}</span>
              </label>
            )}
          </div>
          <SheetFooter>
            <Button type="submit" disabled={busy}>
              {busy ? t("inbox.creating") : t("inbox.create")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

type UnmatchedHelp = Awaited<ReturnType<typeof getUnmatchedHelp>>

/** Conversation « À rapprocher » : l'humain choisit explicitement la fiche, avec une confirmation avant rattachement. */
function UnmatchedPanel({ conversationId, help }: { conversationId: string; help: UnmatchedHelp }) {
  const { t } = useI18n()
  const { run, busy } = useAction()
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<ContactChoice[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [choice, setChoice] = useState<ContactChoice | null>(null)
  // Case de mémorisation durable : décochée par défaut, jamais cochée automatiquement.
  const [rememberOn, setRememberOn] = useState(false)
  useEffect(() => {
    setQuery("")
    setResults(null)
    setChoice(null)
    setRememberOn(false)
  }, [conversationId])
  useEffect(() => {
    setRememberOn(false)
  }, [choice?.id])

  const search = async (e: FormEvent) => {
    e.preventDefault()
    if (query.trim().length < 2) return
    setSearching(true)
    try {
      setResults(await searchContactsToAttach({ data: { query } }))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSearching(false)
    }
  }
  const remember = help?.remember
  const attach = async () => {
    if (!choice) return
    const box: { r: Awaited<ReturnType<typeof attachConversationToContact>> | null } = { r: null }
    const ok = await run(async () => {
      box.r = await attachConversationToContact({ data: { conversationId, contactId: choice.id, remember: rememberOn && !!remember?.available } })
    })
    if (!ok) return
    setChoice(null)
    const a = box.r?.alias
    toast.ok(
      a === "created"
        ? t("inbox.unmatched.aliasCreated", { key: box.r?.aliasLabel ?? "" })
        : a === "already_same"
          ? t("inbox.unmatched.aliasAlready")
          : a === "refused_other_contact"
            ? t("inbox.unmatched.aliasRefusedOther")
            : a === "refused_shared_email"
              ? t("inbox.unmatched.aliasRefusedShared")
              : a === "refused_no_key"
                ? t("inbox.unmatched.aliasRefusedNoKey")
                : t("inbox.unmatched.done"),
    )
  }

  const who = help?.who ?? "—"
  return (
    <div className="grid gap-3 border-b bg-amber-50/60 p-4 text-sm dark:bg-amber-950/20" data-testid="unmatched-panel">
      <p className="flex items-center gap-1.5 font-medium">
        <LinkIcon className="size-4" /> {t("inbox.unmatched.title")}
      </p>
      <p className="text-muted-foreground">{t("inbox.unmatched.hint", { who })}</p>
      {help && help.suggested.length > 0 && (
        <div className="grid gap-2">
          <p className="text-xs font-medium">{t("inbox.unmatched.suggested")}</p>
          {help.suggested.map((c) => (
            <ChoiceCard key={c.id} c={c} onPick={() => setChoice(c)} />
          ))}
        </div>
      )}
      <form onSubmit={search} className="grid gap-1.5">
        <label htmlFor="unmatched-q" className="text-xs font-medium">
          {t("inbox.unmatched.searchLabel")}
        </label>
        <div className="flex gap-2">
          <Input id="unmatched-q" value={query} onChange={(e) => setQuery(e.target.value)} minLength={2} />
          <Button type="submit" variant="outline" disabled={searching || query.trim().length < 2}>
            {t("inbox.unmatched.search")}
          </Button>
        </div>
      </form>
      {results && (results.length === 0 ? <p className="text-muted-foreground">{t("inbox.unmatched.none")}</p> : results.map((c) => <ChoiceCard key={c.id} c={c} onPick={() => setChoice(c)} />))}

      <Sheet open={!!choice} onOpenChange={(o) => !o && setChoice(null)}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{t("inbox.unmatched.confirmTitle")}</SheetTitle>
            <SheetDescription>{t("inbox.unmatched.confirmFrom", { who })}</SheetDescription>
          </SheetHeader>
          <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 text-sm">
            <p className="text-xs font-medium">{t("inbox.unmatched.confirmTo")}</p>
            {choice && <ChoiceCard c={choice} />}
            <p className="text-muted-foreground">{t("inbox.unmatched.effects")}</p>
            {remember &&
              (remember.available ? (
                <div className="grid gap-1.5 rounded-lg border p-3">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={rememberOn} onChange={(e) => setRememberOn(e.target.checked)} data-testid="unmatched-remember" />
                    <span>{t("inbox.unmatched.remember", { key: remember.label ?? "" })}</span>
                  </label>
                  <p className="text-xs text-muted-foreground">{t("inbox.unmatched.rememberHint")}</p>
                  {help?.channel === "E-mail" && <p className="text-xs font-medium text-amber-700 dark:text-amber-400">{t("inbox.unmatched.rememberEmailWarn")}</p>}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{remember.reason === "shared_email" ? t("inbox.unmatched.rememberShared") : t("inbox.unmatched.rememberNoKey")}</p>
              ))}
          </div>
          <SheetFooter>
            <Button type="button" disabled={busy} onClick={() => void attach()} data-testid="unmatched-confirm">
              {t("inbox.unmatched.confirm")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setChoice(null)}>
              {t("common.cancel")}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  )
}

/** Fiche candidate avec de quoi la distinguer d'une autre : coordonnées, origine, ancienneté et activité. */
function ChoiceCard({ c, onPick }: { c: ContactChoice; onPick?: () => void }) {
  const { t } = useI18n()
  return (
    <div className="grid gap-0.5 rounded-lg border bg-card p-3" data-testid="unmatched-choice">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{c.name}</span>
        {onPick && (
          <Button type="button" size="sm" variant="outline" onClick={onPick}>
            {t("inbox.unmatched.attach")}
          </Button>
        )}
      </div>
      <span className="text-xs text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(" · ") || "—"}</span>
      <span className="text-xs text-muted-foreground">{[c.status, c.source].filter(Boolean).join(" · ")}</span>
      <span className="text-xs text-muted-foreground">{t("inbox.unmatched.created", { date: formatDateTime(c.createdAt) })}</span>
      <span className="text-xs text-muted-foreground">{t("inbox.unmatched.stats", { deals: c.openDeals, notes: c.notes, convs: c.conversations })}</span>
    </div>
  )
}
