//  @ts-check

import { tanstackConfig } from "@tanstack/eslint-config"

export default [
  ...tanstackConfig,
  {
    rules: {
      "import/no-cycle": "off",
      "import/order": "off",
      "sort-imports": "off",
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/require-await": "off",
      "pnpm/json-enforce-catalog": "off",
      // Sans noUncheckedIndexedAccess, TypeScript croit qu'un « const [row] = await db.select()… » est toujours
      // défini : ces deux règles demanderaient alors de supprimer les contrôles « introuvable », qui sont nécessaires.
      "@typescript-eslint/no-unnecessary-condition": "off",
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
    },
  },
  {
    ignores: ["eslint.config.js", ".prettierrc", ".vercel/**", ".output/**", "dist/**", "public/sw.js"],
  },
]
