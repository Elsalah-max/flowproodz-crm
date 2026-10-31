import { createServerFn } from "@tanstack/react-start"

/** Réglages publics (sans secret) lus à l'exécution : l'identifiant Google Analytics du site public. */
export const getPublicConfig = createServerFn({ method: "GET" }).handler(async () => {
  const id = process.env.GA_MEASUREMENT_ID?.trim() ?? ""
  return { gaId: /^G-[A-Z0-9]{6,14}$/.test(id) ? id : null }
})
