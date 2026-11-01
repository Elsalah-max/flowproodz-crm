import { createFileRoute } from "@tanstack/react-router"
import { API_ENDPOINTS, API_EVENTS, API_RATE_LIMIT_PER_MINUTE, API_VERSION } from "@/lib/api-spec"
import type { Endpoint, Field } from "@/lib/api-spec"

export const Route = createFileRoute("/docs/api")({
  head: () => ({ meta: [{ title: "API Flowproodz CRM — documentation" }] }),
  component: ApiDocs,
})

const METHOD_STYLE: Record<Endpoint["method"], string> = {
  GET: "bg-blue-500/10 text-blue-700",
  POST: "bg-emerald-500/10 text-emerald-700",
  PATCH: "bg-amber-500/15 text-amber-700",
  DELETE: "bg-red-500/10 text-red-700",
}

function Fields({ title, fields }: { title: string; fields: Record<string, Field> }) {
  return (
    <div className="mt-2">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="mt-1 grid gap-0.5 text-xs">
        {Object.entries(fields).map(([name, f]) => (
          <li key={name}>
            <code className="font-semibold">{name}</code> <span className="text-muted-foreground">({f.type}{f.required ? ", obligatoire" : ""}{f.enum ? ` : ${f.enum.join(" | ")}` : ""})</span>
            {f.description && <span className="text-muted-foreground"> — {f.description}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs leading-5">{children}</pre>
}

function ApiDocs() {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://VOTRE-DOMAINE"
  const base = `${origin}/api/v1`
  const tags = [...new Set(API_ENDPOINTS.map((e) => e.tag))]
  return (
    <div className="min-h-svh bg-background">
      <main className="mx-auto grid max-w-4xl gap-10 px-5 py-10">
        <header className="grid gap-2">
          <p className="text-sm font-medium text-primary">Flowproodz CRM · v{API_VERSION}</p>
          <h1 className="text-3xl font-semibold tracking-tight">API : connecter un agent ou un outil à votre CRM</h1>
          <p className="text-muted-foreground">
            Une plateforme d'agents (ou n'importe quel logiciel) peut lire et modifier vos contacts, entreprises, opportunités, activités et factures, et déposer des messages dans l'Inbox. Tout passe par des adresses web simples qui répondent en JSON.
          </p>
          <p className="text-sm">
            Fichier OpenAPI à importer dans votre plateforme : <a className="font-mono text-primary underline" href={`${base}/openapi.json`}>{base}/openapi.json</a>
          </p>
        </header>

        <section className="grid gap-3">
          <h2 className="text-xl font-semibold">1. Se connecter</h2>
          <ol className="grid list-decimal gap-1 pl-5 text-sm">
            <li>Dans le CRM : <strong>Intégrations &gt; API</strong>, créez une clé en choisissant ses droits (<em>lecture seule</em> ou <em>lecture et écriture</em>). Elle commence par <code>fp_</code> et n'est affichée qu'une fois.</li>
            <li>Dans votre plateforme d'agents, importez le fichier OpenAPI ci-dessus (ou appelez les adresses à la main) et mettez la clé dans l'en-tête <code>Authorization: Bearer fp_…</code>.</li>
            <li>Chaque clé est liée à <strong>un seul espace</strong> : elle ne peut jamais voir les données d'un autre client. Vous voyez dans Intégrations &gt; API tout ce que l'agent a demandé.</li>
          </ol>
          <Code>{`curl ${base}/me \\\n  -H "Authorization: Bearer fp_votre_cle"`}</Code>
        </section>

        <section className="grid gap-3">
          <h2 className="text-xl font-semibold">2. Exemples</h2>
          <p className="text-sm font-medium">Importer une liste de prospects (les doublons sont ignorés)</p>
          <Code>{`curl -X POST ${base}/contacts/bulk \\\n  -H "Authorization: Bearer fp_votre_cle" -H "Content-Type: application/json" \\\n  -d '{"contacts":[{"firstName":"Amine","lastName":"Ben Salah","phone":"+216 20 123 456","source":"Salon"},{"firstName":"Sarra","email":"sarra@exemple.tn"}]}'`}</Code>
          <p className="text-sm font-medium">Retrouver les factures en retard puis envoyer une relance</p>
          <Code>{`curl "${base}/invoices?status=overdue" -H "Authorization: Bearer fp_votre_cle"\ncurl -X POST ${base}/invoices/ID/reminder \\\n  -H "Authorization: Bearer fp_votre_cle" -H "Content-Type: application/json" \\\n  -d '{"message":"Merci de régulariser dès que possible."}'`}</Code>
          <p className="text-sm font-medium">Faire avancer une opportunité</p>
          <Code>{`curl -X PATCH ${base}/deals/ID \\\n  -H "Authorization: Bearer fp_votre_cle" -H "Content-Type: application/json" \\\n  -d '{"stage":"Négociation","amount":4500}'`}</Code>
        </section>

        <section className="grid gap-3">
          <h2 className="text-xl font-semibold">3. Règles</h2>
          <ul className="grid list-disc gap-1 pl-5 text-sm">
            <li><strong>Droits</strong> : une clé « lecture seule » ne peut utiliser que les adresses <code>GET</code> (erreur 403 sinon).</li>
            <li><strong>Limite</strong> : {API_RATE_LIMIT_PER_MINUTE} requêtes par minute et par clé (erreur 429 avec l'en-tête <code>Retry-After</code>).</li>
            <li><strong>Listes</strong> : <code>?limit=50&amp;offset=0</code> (200 maximum). Réponse : <code>{`{ "data": [...], "total": 123, "limit": 50, "offset": 0 }`}</code>.</li>
            <li><strong>Erreurs</strong> : <code>{`{ "error": { "code": "validation_error", "message": "…", "details": [...] } }`}</code> avec le code HTTP adapté (400, 401, 403, 404, 409, 422, 429).</li>
            <li><strong>Doublons</strong> : créer un contact dont l'e-mail ou le téléphone existe déjà répond 409 avec <code>existingId</code>.</li>
            <li><strong>Suppression</strong> : les contacts, entreprises et opportunités sont <em>archivés</em>, jamais effacés.</li>
            <li><strong>Dates</strong> : format ISO (<code>2026-11-05</code> ou <code>2026-11-05T09:00:00Z</code>) ; les montants sont dans la monnaie de l'espace.</li>
          </ul>
        </section>

        <section className="grid gap-3">
          <h2 className="text-xl font-semibold">4. Adresses disponibles</h2>
          {tags.map((tag) => (
            <div key={tag} className="grid gap-2">
              <h3 className="text-base font-semibold">{tag}</h3>
              <ul className="grid gap-2">
                {API_ENDPOINTS.filter((e) => e.tag === tag).map((e) => (
                  <li key={`${e.method} ${e.path}`} className="rounded-lg border bg-card p-3 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-xs font-bold ${METHOD_STYLE[e.method]}`}>{e.method}</span>
                      <code className="font-semibold">/api/v1{e.path}</code>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{e.scope === "read" ? "lecture" : "écriture"}</span>
                    </p>
                    <p className="mt-1 text-muted-foreground">{e.summary}</p>
                    {e.query && <Fields title="Paramètres d'adresse" fields={e.query} />}
                    {e.body && <Fields title="Corps JSON" fields={e.body} />}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section className="grid gap-3">
          <h2 className="text-xl font-semibold">5. Être prévenu en temps réel (webhooks)</h2>
          <p className="text-sm">
            Dans <strong>Intégrations &gt; API</strong>, ajoutez l'adresse de votre plateforme : le CRM l'appelle à chaque événement. Chaque appel est signé (en-têtes <code>X-Flowproodz-Timestamp</code> et <code>X-Flowproodz-Signature: sha256=…</code>, calculée avec HMAC-SHA256 sur « horodatage.corps » et le secret du webhook).
          </p>
          <ul className="grid list-disc gap-1 pl-5 text-sm">
            {API_EVENTS.map((e) => (
              <li key={e.name}>
                <code>{e.name}</code> : {e.description}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  )
}
