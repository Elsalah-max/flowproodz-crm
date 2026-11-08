import { createFileRoute } from "@tanstack/react-router"

// Serveur MCP du CRM pour les agents externes (Oryxos) : voir server/mcp.ts.
const run = async (request: Request) => {
  const { handleMcp } = await import("@/server/mcp")
  return handleMcp(request)
}

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      POST: ({ request }) => run(request),
      GET: ({ request }) => run(request),
      DELETE: ({ request }) => run(request),
    },
  },
})
