// Lecture des documents fournis à l'Agent (catalogues, tarifs, conditions) : leur texte est ce que l'Agent connaît.
// PDF avec du vrai texte : extrait MOT POUR MOT par une bibliothèque (aucune IA, les prix restent exacts).
// PDF scanné et images : lus par reconnaissance (modèle), marqués « à vérifier » pour le propriétaire et pour l'Agent.
// Fichier SERVEUR uniquement (jamais importé par un écran).
//
// État d'un document (colonne text_content) : null = pas encore lu (relu plus tard) ; "" = lu, aucun texte ; texte = lu.
import { and, asc, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/db"
import { agentDocument } from "@/db/schema"
import { AgentUnavailable, transcribeDocument } from "./agent-llm"

/** En tête du texte lu par reconnaissance : l'Agent sait qu'il peut contenir des erreurs, l'écran affiche « à vérifier ». */
export const OCR_HEADER = "[Texte lu automatiquement sur une image ou un scan : il peut contenir des erreurs de lecture. En cas de doute sur un prix ou un chiffre, vérifie avec le responsable.]"
const MAX_TEXT = 200_000
const READABLE = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"]

/** Texte d'un PDF, page par page (sans IA). Lève une erreur si le fichier n'est pas un PDF lisible. */
export async function pdfText(buf: Buffer): Promise<{ text: string; pages: number }> {
  const { extractText, getDocumentProxy } = await import("unpdf")
  const pdf = await getDocumentProxy(new Uint8Array(buf))
  const { totalPages, text } = await extractText(pdf, { mergePages: false })
  const pages = (Array.isArray(text) ? text : [text]).map((p) => p.replace(/[ \t]+\n/g, "\n").trim())
  const joined = pages.length > 1 ? pages.map((p, i) => `--- Page ${i + 1} ---\n${p}`).join("\n\n") : (pages[0] ?? "")
  return { text: joined.trim(), pages: totalPages }
}

/** Un PDF sans vrai texte (scan, photo) : presque aucune lettre ni chiffre par page. */
export const looksScanned = (text: string, pages: number) => (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 25 * Math.max(1, pages)

export type ReadResult = { status: "read" | "ocr" | "empty" | "pending"; text: string | null; error?: string }

/** Lit un document ; ne lève jamais d'erreur. « pending » = à relire plus tard (clé absente, limite du mois, panne du modèle). */
export async function extractDocumentText(orgId: string, mime: string, name: string, buf: Buffer, opts: { allowOcr?: boolean } = {}): Promise<ReadResult> {
  const allowOcr = opts.allowOcr ?? true
  if (mime.startsWith("text/")) {
    const text = buf.toString("utf8").slice(0, MAX_TEXT).trim()
    return { status: text ? "read" : "empty", text }
  }
  if (!READABLE.includes(mime)) return { status: "empty", text: "" }
  if (mime === "application/pdf") {
    let r: { text: string; pages: number }
    try {
      r = await pdfText(buf)
    } catch (e) {
      // PDF abîmé ou protégé : la reconnaissance du modèle peut parfois le lire quand même.
      if (!allowOcr) return { status: "pending", text: null }
      return ocr(orgId, mime, name, buf, e instanceof Error ? e.message : "PDF illisible")
    }
    if (!looksScanned(r.text, r.pages)) return { status: "read", text: r.text.slice(0, MAX_TEXT) }
  }
  if (!allowOcr) return { status: "pending", text: null }
  return ocr(orgId, mime, name, buf)
}

async function ocr(orgId: string, mime: string, name: string, buf: Buffer, previous?: string): Promise<ReadResult> {
  try {
    const t = await transcribeDocument(orgId, buf, mime, name)
    return t ? { status: "ocr", text: `${OCR_HEADER}\n${t}`.slice(0, MAX_TEXT) } : { status: "empty", text: "" }
  } catch (e) {
    if (e instanceof AgentUnavailable) return { status: "pending", text: null, error: e.message }
    // Erreur inattendue (fichier refusé par le modèle…) : document marqué illisible, jamais relu en boucle.
    console.error("[agent] lecture du document", name, previous ?? "", e)
    return { status: "empty", text: "", error: e instanceof Error ? e.message : "erreur" }
  }
}

/** Lit un document enregistré et garde son texte. Ne touche à rien s'il est déjà lu ou s'il faut réessayer plus tard. */
export async function readStoredDocument(id: string, opts: { allowOcr?: boolean } = {}): Promise<ReadResult["status"] | "missing"> {
  const [d] = await db.select().from(agentDocument).where(eq(agentDocument.id, id)).limit(1)
  if (!d) return "missing"
  if (d.textContent !== null) return d.textContent ? "read" : "empty"
  const r = await extractDocumentText(d.organizationId, d.mime, d.name, Buffer.from(d.data), opts)
  if (r.status !== "pending") await db.update(agentDocument).set({ textContent: r.text ?? "" }).where(and(eq(agentDocument.id, id), isNull(agentDocument.textContent)))
  return r.status
}

/** Tâche du matin : relit les documents encore non lus (PDF et images ajoutés avant cette fonction, ou lecture échouée). */
export async function readPendingDocuments(limit = 20) {
  const rows = await db
    .select({ id: agentDocument.id })
    .from(agentDocument)
    .where(and(isNull(agentDocument.textContent), inArray(agentDocument.mime, READABLE)))
    .orderBy(asc(agentDocument.createdAt))
    .limit(limit)
  const done: Record<string, number> = {}
  for (const r of rows) {
    const s = await readStoredDocument(r.id).catch(() => "pending" as const)
    done[s] = (done[s] ?? 0) + 1
  }
  return { checked: rows.length, ...done }
}
