import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { agentConfigChange, agentProfile, member, organization } from "@/db/schema"
import { priceCommand, priceUpdate } from "./owner-price-core"
import { newId } from "./util"

export async function applyOwnerPrice(orgId: string, userId: string, name: string, text: string) {
  const cmd = priceCommand(text)
  if (!cmd) return null
  return db.transaction(async (tx) => {
    const [owner] = await tx.select({ currency: organization.currency }).from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(and(eq(member.organizationId, orgId), eq(member.userId, userId), eq(member.role, "owner"), eq(organization.isDemo, false), eq(organization.plan, "ia"))).limit(1)
    if (!owner || owner.currency !== "TND") return "Aucun changement. Cette commande est réservée au propriétaire d’un espace Agent en dinars tunisiens."
    const [profile] = await tx.select().from(agentProfile).where(eq(agentProfile.organizationId, orgId)).for("update").limit(1)
    const change = profile && priceUpdate(profile.offers, cmd)
    if (!profile || !change) return "Aucun changement. Vérifie le nom exact, le prix actuel et la devise dans Former. Pour une grille ou un devis sur mesure, modifie directement la fiche."
    const { index, offer, price } = change
    if (price === offer.price) return "Le tarif de « " + offer.name + " » est déjà à " + price + "."
    const offers = profile.offers.map((o, i) => i === index ? { ...o, price } : o)
    const now = new Date()
    await tx.update(agentProfile).set({
      offers, updatedBy: userId, updatedAt: now, summaryValidatedAt: null, configState: "a_verifier", configStateChangedAt: now,
    }).where(eq(agentProfile.organizationId, orgId))
    await tx.insert(agentConfigChange).values({
      id: newId(), organizationId: orgId, fieldKey: "offers." + index + ".price",
      oldValue: offer.name + " · " + offer.price, newValue: offer.name + " · " + price,
      source: "conversation", confirmed: true, authorId: userId, authorName: name.slice(0, 120),
    })
    return "Tarif de « " + offer.name + " » modifié de " + offer.price + " à " + price + ". Vérifie le résumé, les documents et les brouillons, puis relance l’audit avant la reprise automatique."
  })
}
