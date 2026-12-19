# Tests et validation

Date : 2026-12-17

| Commande / test | Résultat |
|---|---|
| `npm run typecheck --workspace web` | PASS |
| `npm run build --workspace web` | PASS |
| `node --test src/lib/*.test.ts src/server/*.test.ts` depuis `apps/web` | PASS — 303/303 |
| Même commande depuis la racine | FAIL — trois tests ont des chemins relatifs incorrects |
| `npx eslint .` depuis `apps/web` | PASS — 0 erreur, 0 avertissement |
| `GET https://flowproodz.com/` | PASS — 200 |
| `GET https://flowproodz.com/healthz` | PASS — 200 |
| Webhook Meta réel | NOT TESTED |
| Webhook Kapso réel | BLOCKED — compte/clé absents |
| OAuth Composio réel | BLOCKED — clé/connecteurs absents |
| Supabase compte croisé | NOT TESTED |
| Charge cinq utilisateurs | NOT TESTED |

La correction de l'isolation de déduplication a été suivie par un typecheck et 41 tests ciblés : **41/41 PASS**.
