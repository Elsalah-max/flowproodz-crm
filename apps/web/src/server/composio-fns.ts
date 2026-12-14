// Fonctions serveur appelées par l'écran Intégrations pour les plateformes autorisées via Composio.
import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { COMPOSIO_CATALOG, COMPOSIO_TOOLKIT_IDS } from "@/lib/composio-allowlist"
import { auditS } from "./audit"
import { composioStatusOf, createComposioConnectLink, disconnectComposioOf } from "./composio-run"
import { publicBaseUrl } from "./mailer"
import { authed, ownerNotDemo } from "./session"

type AuditSession = { session: { organizationId: string; userId: string; name: string } }

const toolkitSchema = z.object({ toolkit: z.enum(COMPOSIO_TOOLKIT_IDS) })

export const getComposioStatus = createServerFn({ method: "GET" })
  .middleware([authed])
  .handler(async ({ context }) => composioStatusOf(context.session.organizationId))

export const startComposioConnect = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(toolkitSchema)
  .handler(async ({ data, context }) => {
    const url = await createComposioConnectLink(context.session.organizationId, data.toolkit, publicBaseUrl())
    await auditS((context as unknown as AuditSession).session, "integrations.composio_link", `Connexion ${COMPOSIO_CATALOG[data.toolkit].label} (Composio) démarrée`)
    return { url }
  })

export const disconnectComposio = createServerFn({ method: "POST" })
  .middleware([ownerNotDemo])
  .validator(toolkitSchema)
  .handler(async ({ data, context }) => {
    await disconnectComposioOf(context.session.organizationId, data.toolkit)
    await auditS((context as unknown as AuditSession).session, "integrations.composio_removed", `${COMPOSIO_CATALOG[data.toolkit].label} (Composio) déconnecté`)
    return { ok: true }
  })
