# Performance

## Mesures disponibles

- Build web de production : réussi.
- `/healthz` public : HTTP 200.
- Tests unitaires : 303 tests en environ 2,2 secondes depuis `apps/web`.
- Le modèle local Qwen testé précédemment peut fonctionner sur CPU ; la première génération à froid est beaucoup plus lente que les générations chaudes.

## Limites observées

- Les appels LLM locaux passent par Cloudflare et dépendent du PC, d'Ollama et du proxy.
- Le chat interne est borné à deux étapes et 512 tokens, mais un appel distant peut encore dépasser le délai si le PC est froid ou indisponible.
- Aucun benchmark de cinq sessions simultanées n'a été exécuté.

Statut : **PARTIAL**. La disponibilité du PC local reste un prérequis de production.
