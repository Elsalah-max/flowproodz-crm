'use client'

import { useState } from 'react'
import { Bot, Send, Loader2, User, Check, X, Mail, Users, Building2, Handshake, Eye, FileText } from 'lucide-react'
import { Button } from '@workspace/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/ui/components/card'
import { Textarea } from '@workspace/ui/components/textarea'
import { Badge } from '@workspace/ui/components/badge'
import { cn } from '@workspace/ui/lib/utils'

interface Action {
  id: string
  type: 'create_contact' | 'create_company' | 'create_deal' | 'send_email' | 'update_lead' | 'send_message'
  status: 'pending' | 'approved' | 'rejected' | 'executed'
  title: string
  description: string
  details: any
  reasoning?: string
}

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  actions?: Action[]
}

export function AiAgentPage() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      role: 'assistant',
      content: "Bonjour ! Je suis votre agent IA. Donnez-moi une mission : cr?er des contacts, envoyer des emails, qualifier des prospects, etc. Je vous proposerai des actions ? valider avant ex?cution.",
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [actions, setActions] = useState<Action[]>([])

  const handleSend = async () => {
    if (!input.trim() || loading) return
    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: input.trim() }
    setMessages((m) => [...m, userMsg])
    setInput('')
    setLoading(true)

    // Simulate agent thinking and proposing actions
    setTimeout(() => {
      const newActions: Action[] = [
        {
          id: 'act_1',
          type: 'create_contact',
          status: 'pending',
          title: 'Cr?er un contact',
          description: 'Ajouter Marie Dupont ? vos contacts',
          details: { firstName: 'Marie', lastName: 'Dupont', email: 'marie.dupont@example.com', phone: '+33 6 12 34 56 78' },
          reasoning: "D'apr?s votre demande, je propose de cr?er ce contact dans votre CRM.",
        },
        {
          id: 'act_2',
          type: 'send_email',
          status: 'pending',
          title: 'Envoyer un email',
          description: 'Email de prise de contact ? Marie Dupont',
          details: { to: 'marie.dupont@example.com', subject: 'Prise de contact - Flowproodz', body: 'Bonjour Marie,\n\nSuite ? notre ?change, je vous contacte pour discuter de vos besoins...\n\nCordialement,\nL\'?quipe Flowproodz' },
          reasoning: "Je peux r?diger et envoyer cet email apr?s votre validation.",
        },
      ]
      setActions(newActions)
      const assistantMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: "J'ai analys? votre mission. Voici les actions que je propose d'effectuer. Veuillez les valider une par une ou toutes ensemble avant ex?cution.",
        actions: newActions,
      }
      setMessages((m) => [...m, assistantMsg])
      setLoading(false)
    }, 1000)
  }

  const approveAction = (actionId: string) => {
    setActions((prev) => prev.map((a) => (a.id === actionId ? { ...a, status: 'approved' } : a)))
    setTimeout(() => {
      setActions((prev) => prev.map((a) => (a.id === actionId ? { ...a, status: 'executed' } : a)))
    }, 500)
  }

  const rejectAction = (actionId: string) => {
    setActions((prev) => prev.map((a) => (a.id === actionId ? { ...a, status: 'rejected' } : a)))
  }

  const approveAll = () => {
    setActions((prev) => prev.map((a) => (a.status === 'pending' ? { ...a, status: 'approved' } : a)))
    setTimeout(() => {
      setActions((prev) => prev.map((a) => (a.status === 'approved' ? { ...a, status: 'executed' } : a)))
    }, 500)
  }

  const getActionIcon = (type: Action['type']) => {
    switch (type) {
      case 'create_contact':
        return <Users className="size-4" />
      case 'create_company':
        return <Building2 className="size-4" />
      case 'create_deal':
        return <Handshake className="size-4" />
      case 'send_email':
        return <Mail className="size-4" />
      default:
        return <FileText className="size-4" />
    }
  }

  const pendingCount = actions.filter((a) => a.status === 'pending').length

  return (
    <div className="flex h-[calc(100vh-8rem)] gap-4">
      {/* Chat Section */}
      <div className="flex flex-1 flex-col">
        <Card className="flex flex-1 flex-col">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2">
              <Bot className="size-5" />
              Agent IA
              <Badge variant="secondary">Actif</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col p-0">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.map((msg) => (
                <div key={msg.id} className={cn('flex gap-3', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
                  {msg.role === 'assistant' && (
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
                      <Bot className="size-4 text-primary" />
                    </div>
                  )}
                  <div className={cn('max-w-[70%] rounded-lg px-4 py-2', msg.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
                    <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                  </div>
                  {msg.role === 'user' && (
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                      <User className="size-4" />
                    </div>
                  )}
                </div>
              ))}
              {loading && (
                <div className="flex gap-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
                    <Bot className="size-4 text-primary" />
                  </div>
                  <div className="rounded-lg bg-muted px-4 py-2">
                    <Loader2 className="size-4 animate-spin" />
                  </div>
                </div>
              )}
            </div>
            <div className="border-t p-4">
              <div className="flex gap-2">
                <Textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Donnez une mission ? l'agent (ex: Cr?er des contacts et envoyer des emails de bienvenue)..."
                  className="min-h-[60px]"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      handleSend()
                    }
                  }}
                />
                <Button onClick={handleSend} disabled={loading || !input.trim()}>
                  <Send className="size-4" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Actions Panel */}
      <div className="w-96">
        <Card className="h-full">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center justify-between">
              <span className="flex items-center gap-2">
                <FileText className="size-5" />
                Actions ? valider
              </span>
              {pendingCount > 0 && (
                <Button size="sm" onClick={approveAll}>
                  Tout valider
                </Button>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-3 overflow-y-auto max-h-[calc(100vh-12rem)]">
            {actions.length === 0 ? (
              <div className="text-center text-muted-foreground py-8">
                <FileText className="size-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">Aucune action en attente</p>
                <p className="text-xs">L'agent proposera des actions ? valider ici</p>
              </div>
            ) : (
              actions.map((action) => (
                <Card key={action.id} className={cn(
                  'border',
                  action.status === 'executed' && 'bg-green-50 border-green-200 dark:bg-green-950/20 dark:border-green-800',
                  action.status === 'rejected' && 'bg-red-50 border-red-200 dark:bg-red-950/20 dark:border-red-800',
                  action.status === 'approved' && 'bg-blue-50 border-blue-200 dark:bg-blue-950/20 dark:border-blue-800'
                )}>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2">
                        {getActionIcon(action.type)}
                        {action.title}
                      </span>
                      <Badge variant={
                        action.status === 'executed' ? 'default' :
                        action.status === 'approved' ? 'secondary' :
                        action.status === 'rejected' ? 'destructive' : 'outline'
                      }>
                        {action.status === 'pending' && 'En attente'}
                        {action.status === 'approved' && 'Approuv?'}
                        {action.status === 'executed' && 'Ex?cut?'}
                        {action.status === 'rejected' && 'Rejet?'}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 pt-0">
                    <p className="text-xs text-muted-foreground">{action.description}</p>
                    {action.reasoning && (
                      <div className="rounded bg-muted p-2">
                        <p className="text-xs italic">{action.reasoning}</p>
                      </div>
                    )}
                    <div className="rounded bg-background p-2 space-y-1">
                      {Object.entries(action.details).map(([key, value]) => (
                        <div key={key} className="flex justify-between text-xs">
                          <span className="text-muted-foreground capitalize">{key}:</span>
                          <span className="font-medium truncate max-w-[150px]">{String(value)}</span>
                        </div>
                      ))}
                    </div>
                    {action.status === 'pending' && (
                      <div className="flex gap-2">
                        <Button size="sm" className="flex-1" onClick={() => approveAction(action.id)}>
                          <Check className="size-3 mr-1" />
                          Valider
                        </Button>
                        <Button size="sm" variant="outline" className="flex-1" onClick={() => rejectAction(action.id)}>
                          <X className="size-3 mr-1" />
                          Refuser
                        </Button>
                        <Button size="sm" variant="ghost">
                          <Eye className="size-3" />
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
