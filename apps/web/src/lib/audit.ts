// Journal des actions : familles d'actions (préfixe de « action », ex. « billing.invoice_void »).
export const AUDIT_GROUPS = ["auth", "security", "team", "billing", "contacts", "settings", "integrations", "data", "admin"] as const
export type AuditGroup = (typeof AUDIT_GROUPS)[number]
