import { useRef, useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { FileTextIcon, PlusIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import { errorMessage } from "@/lib/format"
import { createMediaItem, deleteMediaFile, deleteMediaItem, updateMediaItem, uploadMediaFile } from "@/server/media-fns"

type File = { id: string; name: string; mime: string; size: number; caption: string; kind: "image" | "document" }
type Item = { id: string; code: string; title: string; description: string; archived: boolean; files: File[] }
type Props = { items: Item[]; canEdit: boolean; maxFileBytes: number }

const toBase64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "")
    r.onerror = () => reject(new Error("Fichier illisible"))
    r.readAsDataURL(file)
  })

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`)

/** Photos et documents que l'Agent peut envoyer aux clients sur WhatsApp : une fiche = un bien, un produit ou un service. */
export function MediaLibrary({ items, canEdit, maxFileBytes }: Props) {
  const { t } = useI18n()
  const router = useRouter()
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    try {
      await fn()
      if (ok) toast.ok(ok)
      await router.invalidate()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-4" data-testid="media-library">
      <p className="text-sm text-muted-foreground">{t("media.hint")}</p>
      {canEdit && (
        <section className="grid gap-2 rounded-xl border bg-card p-4" data-testid="media-new">
          <h2 className="text-sm font-semibold">{t("media.new")}</h2>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("media.titlePh")} maxLength={120} aria-label={t("media.titlePh")} />
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("media.descPh")} maxLength={2000} rows={2} aria-label={t("media.descPh")} />
          <Button
            type="button"
            className="w-fit"
            disabled={busy || !title.trim()}
            onClick={() =>
              void run(async () => {
                await createMediaItem({ data: { title, description } })
                setTitle("")
                setDescription("")
              }, t("media.created"))
            }
          >
            <PlusIcon /> {t("media.create")}
          </Button>
        </section>
      )}
      {items.length === 0 && <p className="text-sm text-muted-foreground">{t("media.empty")}</p>}
      {items.map((it) => (
        <ItemCard key={it.id} item={it} canEdit={canEdit} busy={busy} maxFileBytes={maxFileBytes} run={run} />
      ))}
    </div>
  )
}

function ItemCard({ item, canEdit, busy, maxFileBytes, run }: { item: Item; canEdit: boolean; busy: boolean; maxFileBytes: number; run: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(item.title)
  const [desc, setDesc] = useState(item.description)
  const dirty = name.trim() !== item.title || desc !== item.description

  const upload = async (list: FileList | null) => {
    if (!list?.length) return
    for (const f of Array.from(list)) {
      if (f.size > maxFileBytes) {
        toast.error(t("media.tooBig", { name: f.name }))
        continue
      }
      await run(async () => uploadMediaFile({ data: { itemId: item.id, name: f.name, base64: await toBase64(f) } }), t("media.fileAdded", { name: f.name }))
    }
    if (input.current) input.current.value = ""
  }

  return (
    <section className={`grid gap-3 rounded-xl border bg-card p-4 ${item.archived ? "opacity-60" : ""}`} data-testid={`media-item-${item.code}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary" title={t("media.codeHint")}>
          {item.code}
        </span>
        {canEdit ? <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="min-w-48 flex-1" aria-label={t("media.titlePh")} /> : <h3 className="font-medium">{item.title}</h3>}
        {item.archived && <span className="text-xs text-muted-foreground">{t("media.archived")}</span>}
      </div>
      {canEdit ? <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={2000} rows={2} placeholder={t("media.descPh")} aria-label={t("media.descPh")} /> : item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}

      {item.files.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {item.files.map((f) => (
            <li key={f.id} className="group relative overflow-hidden rounded-lg border bg-muted/30">
              <a href={`/api/media/file/${f.id}`} target="_blank" rel="noreferrer" className="block">
                {f.kind === "image" ? (
                  <img src={`/api/media/file/${f.id}`} alt={f.caption || f.name} loading="lazy" className="aspect-square w-full object-cover" />
                ) : (
                  <span className="flex aspect-square w-full flex-col items-center justify-center gap-1 p-2 text-center text-xs">
                    <FileTextIcon className="size-8 text-muted-foreground" />
                    <span className="line-clamp-2 break-all">{f.name}</span>
                  </span>
                )}
              </a>
              <div className="flex items-center justify-between gap-1 px-2 py-1 text-xs text-muted-foreground">
                <span>{kb(f.size)}</span>
                {canEdit && (
                  <button type="button" disabled={busy} aria-label={t("media.deleteFile")} className="rounded p-1 hover:bg-destructive/10 hover:text-destructive" onClick={() => void run(() => deleteMediaFile({ data: { id: f.id } }), t("media.fileDeleted"))}>
                    <Trash2Icon className="size-3.5" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" id={`media-up-${item.id}`} onChange={(e) => void upload(e.target.files)} />
          <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            <UploadIcon /> {t("media.addFiles")}
          </Button>
          <span className="text-xs text-muted-foreground">{t("media.formats", { size: kb(maxFileBytes) })}</span>
          <span className="flex-1" />
          {dirty && (
            <Button type="button" disabled={busy || !name.trim()} onClick={() => void run(() => updateMediaItem({ data: { id: item.id, title: name, description: desc } }), t("media.saved"))}>
              {t("media.save")}
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => updateMediaItem({ data: { id: item.id, archived: !item.archived } }))}>
            {item.archived ? t("media.unarchive") : t("media.archive")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t("media.confirmDelete", { title: item.title }))) void run(() => deleteMediaItem({ data: { id: item.id } }), t("media.deleted"))
            }}
          >
            <Trash2Icon /> {t("media.delete")}
          </Button>
        </div>
      )}
    </section>
  )
}
