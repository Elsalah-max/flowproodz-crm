import { useRef, useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { FileTextIcon, ImageIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { toast } from "@/components/toast"
import { useAction } from "@/components/crm/kit"
import { errorMessage } from "@/lib/format"
import { DOCUMENT_TYPES } from "@/lib/agent-profile"
import { useI18n } from "@/i18n"
import { MAX_CLIENT_DOCUMENTS, MAX_CLIENT_DOCUMENT_BYTES, deleteContactDocument, uploadContactDocument } from "@/server/clients"

type Doc = { id: string; name: string; mime: string; size: number; createdAt: Date }

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "")
    r.onerror = () => reject(new Error("Fichier illisible"))
    r.readAsDataURL(file)
  })

/** Documents fournis par ou pour ce client : contrat, cahier des charges, logo, rapport… Lus aussi par l'Agent. */
export function ClientDocumentsCard({ contactId, docs }: { contactId: string; docs: Doc[] }) {
  const { t } = useI18n()
  const router = useRouter()
  const { run } = useAction()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    let ok = 0
    for (const f of Array.from(files)) {
      try {
        if (f.size > MAX_CLIENT_DOCUMENT_BYTES) throw new Error(t("clDoc.tooBig", { name: f.name }))
        await uploadContactDocument({ data: { contactId, name: f.name, mime: f.type || "application/octet-stream", base64: await toBase64(f) } })
        ok++
      } catch (e) {
        toast.error(`${f.name} : ${errorMessage(e)}`)
      }
    }
    if (ok) toast.ok(t("clDoc.added", { n: ok }))
    if (input.current) input.current.value = ""
    await router.invalidate()
    setBusy(false)
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-sm font-semibold">
          {t("clDoc.title")} <span className="font-normal text-muted-foreground">({docs.length})</span>
        </h2>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="grid gap-2">
          <input
            ref={input}
            id="cl-doc-file"
            type="file"
            multiple
            accept={Object.keys(DOCUMENT_TYPES).join(",")}
            className="sr-only"
            onChange={(e) => void upload(e.target.files)}
            disabled={busy || docs.length >= MAX_CLIENT_DOCUMENTS}
          />
          <label
            htmlFor="cl-doc-file"
            className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed p-5 text-center text-sm hover:bg-muted has-[:disabled]:cursor-not-allowed"
          >
            <UploadIcon className="size-5 text-muted-foreground" />
            <span className="font-medium">{busy ? t("clDoc.uploading") : t("clDoc.choose")}</span>
            <span className="text-xs text-muted-foreground">{t("clDoc.formats")}</span>
          </label>
        </div>
        {docs.length > 0 && (
          <ul className="divide-y rounded-lg border" data-testid="cl-docs">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <a href={`/api/contact/document/${d.id}`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 hover:underline">
                  {d.mime.startsWith("image/") ? <ImageIcon className="size-4 shrink-0" /> : <FileTextIcon className="size-4 shrink-0" />}
                  <span className="truncate">{d.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {DOCUMENT_TYPES[d.mime]} · {Math.max(1, Math.round(d.size / 1024))} Ko
                  </span>
                </a>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t("clDoc.remove")} ${d.name}`}
                  onClick={() => void run(() => deleteContactDocument({ data: { id: d.id } }), t("clDoc.deleted"))}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
