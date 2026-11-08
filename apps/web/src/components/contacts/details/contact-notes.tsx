import { useState } from "react"
import { PencilIcon, Trash2Icon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { Textarea } from "@workspace/ui/components/textarea"
import { ConfirmDialog, useAction } from "@/components/crm/kit"
import { formatDateTime } from "@/lib/format"
import { useT } from "@/i18n"
import { addContactNote, deleteContactNote, updateContactNote } from "@/server/contacts"

export type NoteRow = { id: string; content: string; authorName: string | null; createdAt: Date; updatedAt: Date }

/** Notes et comptes rendus d'échanges : ce qui a été dit, le besoin, la suite prévue. */
export function ContactNotes({ contactId, notes }: { contactId: string; notes: NoteRow[] }) {
  const t = useT()
  const { run, busy } = useAction()
  const [draft, setDraft] = useState("")
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [toDelete, setToDelete] = useState<NoteRow | null>(null)

  const add = async () => {
    if (await run(() => addContactNote({ data: { contactId, content: draft } }), t("note.added"))) setDraft("")
  }
  const save = async () => {
    if (editing && (await run(() => updateContactNote({ data: { id: editing.id, content: editing.text } }), t("note.saved")))) setEditing(null)
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-sm font-semibold">
          {t("note.title")} <span className="font-normal text-muted-foreground">({notes.length})</span>
        </h2>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-2">
          <Textarea aria-label={t("note.new")} placeholder={t("note.placeholder")} rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <Button className="justify-self-end" size="sm" disabled={busy || !draft.trim()} onClick={() => void add()}>
            {t("note.add")}
          </Button>
        </div>
        {notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("note.empty")}</p>
        ) : (
          <ul className="grid gap-3">
            {notes.map((n) => (
              <li key={n.id} className="rounded-lg border bg-muted/30 p-3 text-sm">
                <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {n.authorName ?? "—"} · {formatDateTime(n.createdAt)}
                    {new Date(n.updatedAt).getTime() - new Date(n.createdAt).getTime() > 1000 ? ` · ${t("note.edited")}` : ""}
                  </span>
                  <span className="flex">
                    <Button variant="ghost" size="icon-sm" aria-label={t("note.editAria")} onClick={() => setEditing({ id: n.id, text: n.content })}>
                      <PencilIcon />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t("note.deleteAria")} onClick={() => setToDelete(n)}>
                      <Trash2Icon />
                    </Button>
                  </span>
                </div>
                {editing?.id === n.id ? (
                  <div className="grid gap-2">
                    <Textarea aria-label={t("note.editAria")} rows={4} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                        {t("common.cancel")}
                      </Button>
                      <Button size="sm" disabled={busy || !editing.text.trim()} onClick={() => void save()}>
                        {t("common.save")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap break-words">{n.content}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t("note.deleteTitle")}
        description={t("note.deleteText")}
        confirmLabel={t("note.delete")}
        onConfirm={async () => {
          if (toDelete) await run(() => deleteContactNote({ data: { id: toDelete.id } }), t("note.deleted"))
        }}
      />
    </Card>
  )
}
