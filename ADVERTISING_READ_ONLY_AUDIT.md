# Publicités — lecture seule

## Contrôle code

L'outil IA exposé est `ads_report`. Sa description et son implémentation appellent uniquement `metaAdsReport` et `googleAdsReport`. Aucun outil `create`, `update`, `pause`, `start` ou budget Ads n'est exposé à `CHAT_TOOLS`.

## Résultat

- Rapport de dépenses, résultats et rapprochement CRM : **PARTIAL** (code présent, fournisseur non connecté).
- Interdiction dans l'Agent : **PASS au niveau outil**.
- Interdiction fournisseur réelle : **NOT TESTED** ; elle dépend des scopes OAuth effectivement accordés.

Les campagnes ne doivent pas être modifiées depuis l'API Flowproodz tant qu'un test de permissions en staging n'a pas confirmé les scopes minimaux.
