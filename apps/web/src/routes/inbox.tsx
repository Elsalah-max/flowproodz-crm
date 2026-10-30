"use client"

import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"

import {
  load,
  save
  
  
  
  
} from "@/store"
import type {Conversation, Contact, Message, User} from "@/store";

import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { Badge } from "@workspace/ui/components/badge"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import {
  MessageCircle,
  Mail,
  Phone,
} from "lucide-react"

import { AppShell } from "@/components/app-shell"

const channelIcon: Record<string, React.ElementType> = {
  WhatsApp: MessageCircle,
  "E-mail": Mail,
  SMS: Phone,
  Téléphone: Phone,
}

const statusBadge: Record<string, string> = {
  Ouvert: "border-emerald-200 bg-emerald-50 text-emerald-700",
  "Non assigné": "border-amber-200 bg-amber-50 text-amber-700",
  Résolu: "border-blue-200 bg-blue-50 text-blue-700",
}

const priorityBadge: Record<string, string> = {
  Haute: "border-red-200 bg-red-50 text-red-700",
  Normale: "border-blue-200 bg-blue-50 text-blue-700",
  Basse: "border-emerald-200 bg-emerald-50 text-emerald-700",
}

export const Route = createFileRoute("/inbox")({
  component: () => (
    <AppShell>
      <InboxPage />
    </AppShell>
  ),
})

function InboxPage() {
  const data = load()
  const [conversations, setConversations] = useState<Conversation[]>(
    data.conversations
  )
  const [filter, setFilter] = useState<"Ouvert" | "Non assigné" | "Résolu" | "Tous">(
    "Ouvert"
  )
  const [replyOpen, setReplyOpen] = useState<Conversation | null>(null)
  const [assignOpen, setAssignOpen] = useState<Conversation | null>(null)
  const [replyBody, setReplyBody] = useState("")
  const [showDisconnected, setShowDisconnected] = useState(true)

  const filtered = conversations.filter((c: Conversation) => {
    if (filter === "Tous") return true
    if (filter === "Non assigné") return !c.assigneeId
    return c.status === filter
  })

  const contactsById = new Map<string, Contact>(
    data.contacts.map((c) => [c.id, c])
  )
  const usersById = new Map<string, User>(data.users.map((u) => [u.id, u]))

  function addReply(conv: Conversation, body: string) {
    const message: Message = {
      id: "msg-" + Date.now(),
      conversationId: conv.id,
      body,
      direction: "sortant",
      createdAt: new Date().toISOString(),
    }
    const nextMessages = data.messages.concat(message)
    const nextConvs = data.conversations.map((c: Conversation) =>
      c.id === conv.id
        ? {
            ...c,
            lastMessageAt: message.createdAt,
            updatedAt: message.createdAt,
          }
        : c
    )
    save({ ...data, messages: nextMessages, conversations: nextConvs })
    setConversations(nextConvs)
    setReplyBody("")
    setReplyOpen(null)
  }

  function setStatus(conv: Conversation, status: Conversation["status"]) {
    const next = data.conversations.map((c: Conversation) =>
      c.id === conv.id
        ? { ...c, status, updatedAt: new Date().toISOString() }
        : c
    )
    save({ ...data, conversations: next })
    setConversations(next)
    setAssignOpen(null)
    setReplyOpen(null)
  }

  function assign(conv: Conversation, userId: string | null) {
    const status = userId ? "Ouvert" : "Non assigné"
    setStatus(conv, status)
    const next = data.conversations.map((c: Conversation) =>
      c.id === conv.id
        ? { ...c, assigneeId: userId, updatedAt: new Date().toISOString() }
        : c
    )
    save({ ...data, conversations: next })
    setConversations(next)
  }

  function channelLabel(c: Conversation) {
    return c.channel + (showDisconnected ? " (démo)" : "")
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div className="flex flex-col">
            <CardTitle className="text-sm">Inbox — conversations</CardTitle>
            <p className="text-xs text-muted-foreground">
              WhatsApp et e-mail ne sont pas encore connectés.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => setShowDisconnected((v) => !v)}
            >
              {showDisconnected ? "Masquer l'avertissement" : "Afficher l'avertissement"}
            </Button>
          </div>
        </CardHeader>
      </Card>

      <div className="flex flex-col lg:flex-row gap-4">
        <div className="flex-1 min-w-0">
          <Select
            value={filter}
            onValueChange={(v) => setFilter(v as typeof filter)}
          >
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Ouvert">Ouvertes</SelectItem>
              <SelectItem value="Non assigné">Non assignées</SelectItem>
              <SelectItem value="Résolu">Résolues</SelectItem>
              <SelectItem value="Tous">Toutes</SelectItem>
            </SelectContent>
          </Select>

          <Table className="mt-4">
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">Contact</TableHead>
                <TableHead>Sujet</TableHead>
                <TableHead className="w-20">Canal</TableHead>
                <TableHead className="w-20">Priorité</TableHead>
                <TableHead className="w-20">Statut</TableHead>
                <TableHead className="w-20">Responsable</TableHead>
                <TableHead className="w-20">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((conv: Conversation) => {
                const contact = contactsById.get(conv.contactId ?? "")
                const assignee = usersById.get(conv.assigneeId ?? "")
                const Icon = channelIcon[conv.channel]
                return (
                  <TableRow
                    key={conv.id}
                    className="hover:bg-muted cursor-pointer group"
                    onClick={() => setReplyOpen(conv)}
                  >
                    <TableCell className="font-medium">
                      {contact
                        ? contact.firstName + " " + contact.lastName
                        : "—"}
                    </TableCell>
                    <TableCell>{conv.subject}</TableCell>
                    <TableCell className="text-xs flex items-center gap-1">
                      <Icon className="size-4" /> {channelLabel(conv)}
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="secondary" className={priorityBadge[conv.priority]}>
                        {conv.priority}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="secondary" className={statusBadge[conv.status]}>
                        {conv.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      {assignee ? assignee.name : "—"}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          setAssignOpen(conv)
                        }}
                      >
                        {conv.assigneeId ? "Réassigner" : "Assigner"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation()
                          setStatus(
                            conv,
                            conv.status === "Résolu" ? "Ouvert" : "Résolu"
                          )
                        }}
                      >
                        {conv.status === "Résolu" ? "Rouvrir" : "Résoudre"}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-4">
                    Aucune conversation.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        <div className="lg:w-80 border-l bg-muted/50 p-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Détail conversation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {replyOpen ? (
                <>
                  <p className="text-sm font-medium">{replyOpen.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    {channelLabel(replyOpen)} •{" "}
                    {replyOpen.contactId
                      ? contactsById
                          .get(replyOpen.contactId)
                          ?.firstName +
                        " " +
                        contactsById.get(replyOpen.contactId)?.lastName
                      : "—"}
                  </p>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {data.messages
                      .filter((m: Message) => m.conversationId === replyOpen.id)
                      .map((m: Message) => (
                        <div
                          key={m.id}
                          className={`p-2 rounded ${
                            m.direction === "entrant"
                              ? "bg-blue-50 text-blue-900 border border-blue-100"
                              : "bg-emerald-50 text-emerald-900 border border-emerald-100"
                          }`}
                        >
                          <div className="text-xs font-semibold mb-1">
                            {m.direction === "entrant" ? "Contact" : "Moi"}
                          </div>
                          <div className="text-sm">{m.body}</div>
                          <div className="text-[10px] text-muted-foreground mt-1">
                            {new Date(m.createdAt).toLocaleString("fr-FR")}
                          </div>
                        </div>
                      ))}
                  </div>
                  <Textarea
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder="Écrire une réponse…"
                    className="w-full"
                    rows={3}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setReplyOpen(null)}
                    >
                      Annuler
                    </Button>
                    <Button
                      size="sm"
                      disabled={!replyBody.trim()}
                      onClick={() => addReply(replyOpen, replyBody)}
                    >
                      Envoyer
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Sélectionnez une conversation pour répondre.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Assignation */}
      <Dialog
        open={assignOpen !== null}
        onOpenChange={(v) => !v && setAssignOpen(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assigner la conversation</DialogTitle>
            <DialogDescription>
              Choisissez le responsable de{" "}
              <strong>{assignOpen?.subject}</strong>.
            </DialogDescription>
          </DialogHeader>
          <DialogContent className="space-y-2">
            <Select
              value={assignOpen?.assigneeId ?? ""}
              onValueChange={(v) => assign(assignOpen!, v || null)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Sélectionner un responsable" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Non assigné</SelectItem>
                {data.users.map((u: User) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DialogContent>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignOpen(null)}>
              Fermer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
