import { createFileRoute } from "@tanstack/react-router"

const run = async (request: Request, splat: string | undefined) => {
  const path = splat ?? ""
  // La description OpenAPI est publique : une plateforme d'agents peut l'importer pour connaître toutes les actions possibles.
  if (request.method === "GET" && (path === "openapi.json" || path === "")) {
    const { buildOpenApi } = await import("@/lib/api-spec")
    const origin = (process.env.BETTER_AUTH_URL ?? new URL(request.url).origin).replace(/\/$/, "")
    return new Response(JSON.stringify(buildOpenApi(origin), null, 2), { headers: { "Content-Type": "application/json" } })
  }
  const { handleApi } = await import("@/server/api-v1")
  return handleApi(request, path)
}

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: {
      GET: ({ request, params }) => run(request, params._splat),
      POST: ({ request, params }) => run(request, params._splat),
      PATCH: ({ request, params }) => run(request, params._splat),
      DELETE: ({ request, params }) => run(request, params._splat),
    },
  },
})
