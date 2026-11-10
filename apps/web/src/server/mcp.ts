// Serveur MCP du CRM (Streamable HTTP, réponses JSON) : un agent externe (Oryxos…) l'ajoute avec l'adresse
// /api/mcp et l'en-tête « Authorization: Bearer fp_… ». Chaque outil est une action de l'API v1 :
// mêmes droits, même limite de débit, même journal. Réservé aux espaces au pack IA.
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { integrationApiKey, organization } from "@/db/schema"
import { API_ENDPOINTS, API_VERSION } from "@/lib/api-spec"
import type { Endpoint, Field } from "@/lib/api-spec"
import { handleApi } from "./api-v1"
import { sha256 } from "./crypto"

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"]

/** Noms lisibles pour l'agent ; les actions absentes de la liste ne sont pas exposées (import en masse, factures…). */
const TOOL_NAMES: Record<string, string> = {
  "GET /me": "crm_account",
  "GET /stages": "list_deal_stages",
  "GET /contacts": "search_contacts",
  "GET /contacts/{id}": "get_contact",
  "POST /contacts": "create_contact",
  "PATCH /contacts/{id}": "update_contact",
  "GET /contacts/{id}/notes": "list_contact_notes",
  "POST /contacts/{id}/notes": "add_contact_note",
  "GET /companies": "search_companies",
  "GET /companies/{id}": "get_company",
  "POST /companies": "create_company",
  "PATCH /companies/{id}": "update_company",
  "GET /deals": "search_deals",
  "GET /deals/{id}": "get_deal",
  "POST /deals": "create_deal",
  "PATCH /deals/{id}": "update_deal",
  "GET /activities": "list_activities",
  "POST /activities": "create_activity",
  "PATCH /activities/{id}": "update_activity",
  "GET /invoices": "list_invoices",
  "GET /invoices/{id}": "get_invoice",
  "POST /messages": "record_incoming_message",
  "GET /agent/profile": "get_business_profile",
  "GET /conversations": "list_conversations",
  "GET /conversations/{id}": "get_conversation",
  "POST /conversations/{id}/messages": "reply_to_conversation",
}

const INSTRUCTIONS =
  "Outils du CRM Flowproodz de cette entreprise : contacts et prospects, notes d'échanges, entreprises, opportunités, activités, factures (lecture) et conversations de l'Inbox. " +
  "Avant de répondre à un client, lisez get_business_profile : offres, prix, conditions, ton et ce qu'il ne faut jamais promettre. " +
  "Cherchez avant de créer (search_contacts) pour éviter les doublons. Après un échange important, résumez-le avec add_contact_note. " +
  "Pour répondre à un client, utilisez reply_to_conversation avec l'identifiant de la conversation reçu dans l'alerte message.received."

type Tool = { name: string; description: string; inputSchema: Record<string, unknown>; endpoint: Endpoint; pathParams: string[] }

const jsonType = (f: Field) => (f.type === "array" ? { type: "array", items: { type: "object" } } : { type: f.type })

function buildTools(): Tool[] {
  const tools: Tool[] = []
  for (const e of API_ENDPOINTS) {
    const name = TOOL_NAMES[`${e.method} ${e.path}`]
    if (!name) continue
    const pathParams = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)
    const properties: Record<string, unknown> = {}
    const required: string[] = []
    for (const p of pathParams) {
      properties[p] = { type: "string", description: "Identifiant" }
      required.push(p)
    }
    for (const [k, f] of Object.entries({ ...e.query, ...e.body })) {
      properties[k] = { ...jsonType(f), ...(f.description ? { description: f.description } : {}), ...(f.enum ? { enum: f.enum } : {}) }
      if (f.required) required.push(k)
    }
    const access = e.scope === "write" ? " (modifie les données)" : ""
    tools.push({ name, description: e.summary + access, inputSchema: { type: "object", properties, ...(required.length ? { required } : {}) }, endpoint: e, pathParams })
  }
  return tools
}

let cached: Tool[] | null = null
const tools = () => (cached ??= buildTools())

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }
const rpcResult = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result })
const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } })
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

/** Exécute un outil en appelant l'action correspondante de l'API v1 avec la même clé. */
async function callTool(request: Request, tool: Tool, args: Record<string, unknown>) {
  let path = tool.endpoint.path
  for (const p of tool.pathParams) path = path.replace(`{${p}}`, encodeURIComponent(String(args[p] ?? "")))
  const url = new URL(`/api/v1${path}`, request.url)
  const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !tool.pathParams.includes(k)))
  const hasBody = tool.endpoint.method === "POST" || tool.endpoint.method === "PATCH"
  if (!hasBody) for (const [k, v] of Object.entries(rest)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v))
  const inner = new Request(url, {
    method: tool.endpoint.method,
    headers: { authorization: request.headers.get("authorization") ?? "", "content-type": "application/json" },
    body: hasBody ? JSON.stringify(rest) : undefined,
  })
  const res = await handleApi(inner, path.replace(/^\//, ""))
  const text = await res.text()
  return { content: [{ type: "text", text }], isError: res.status >= 400 }
}

async function planOf(request: Request) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")
  if (!m) return null
  const [row] = await db
    .select({ plan: organization.plan })
    .from(integrationApiKey)
    .innerJoin(organization, eq(organization.id, integrationApiKey.organizationId))
    .where(eq(integrationApiKey.keyHash, sha256(m[1]!)))
    .limit(1)
  return row?.plan ?? null
}

async function handleOne(request: Request, msg: RpcRequest) {
  const id = msg.id
  switch (msg.method) {
    case "initialize": {
      const asked = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : ""
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "flowproodz-crm", version: API_VERSION },
        instructions: INSTRUCTIONS,
      })
    }
    case "ping":
      return rpcResult(id, {})
    case "tools/list":
      return rpcResult(id, { tools: tools().map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
    case "tools/call": {
      const name = String(msg.params?.name ?? "")
      const tool = tools().find((t) => t.name === name)
      if (!tool) return rpcError(id, -32602, `Outil inconnu : ${name}`)
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
      return rpcResult(id, await callTool(request, tool, args))
    }
    default:
      return rpcError(id, -32601, `Méthode non prise en charge : ${msg.method ?? "?"}`)
  }
}

export async function handleMcp(request: Request): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } })
  const plan = await planOf(request)
  if (plan === null) return reply({ error: "Clé d'API manquante ou invalide : ajoutez l'en-tête « Authorization: Bearer fp_… »." }, 401)
  if (plan !== "ia") return reply({ error: "L'agent IA est réservé au pack IA. Contactez Flowproodz pour changer de pack." }, 403)
  const raw = (await request.json().catch(() => null)) as RpcRequest | RpcRequest[] | null
  if (!raw || typeof raw !== "object") return reply(rpcError(null, -32700, "JSON invalide"), 400)
  const list = Array.isArray(raw) ? raw : [raw]
  const out = []
  for (const msg of list) {
    // Les notifications (sans id) n'attendent pas de réponse.
    if (msg.id === undefined || msg.id === null) continue
    out.push(await handleOne(request, msg))
  }
  if (out.length === 0) return new Response(null, { status: 202 })
  return reply(Array.isArray(raw) ? out : out[0])
}
