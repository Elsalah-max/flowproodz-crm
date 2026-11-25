// MODÈLES DE DÉROULÉ DE VENTE par métier : le texte proposé au propriétaire dans « Former → Entreprise → Comment se passe une vente ? ».
// Ce texte devient les consignes de vente de l'entreprise (il PRIME sur la méthode générale) : le propriétaire l'adapte à sa façon de vendre.
// Module pur (aucun accès base ni réseau). Chaque modèle fait moins de 3000 caractères (limite d'une réponse de la fiche).

import type { Sector } from "./agent-profile.ts"

export const PLAYBOOK_MAX = 3000

const AGENCE_SERVICES = `Déroulé d'une vente : le DIAGNOSTIC passe avant toute proposition.
1. ACCROCHER : relie tout à son RÉSULTAT (plus de réservations, de demandes, de visibilité), jamais à notre liste de services. Dès qu'il dit ce qu'il fait, propose-lui un oui facile : « Avec une bonne stratégie, on peut augmenter vos réservations en ligne et votre visibilité. Ça vous intéresse ? »
2. DIAGNOSTIC, une question à la fois : comment il trouve ses clients aujourd'hui ; s'il a déjà fait de la publicité (Meta, Google) et s'il en est satisfait. S'il n'est pas satisfait : « Pas grave, ça s'améliore », puis demande ce qui n'a pas marché. Demande aussi s'il a un site web et des réseaux sociaux.
3. LE CADRE : explique que tu ne peux rien proposer sans analyse : « Avant de vous proposer quoi que ce soit, je dois analyser votre site et vos réseaux sociaux. » Demande les liens (site, Instagram, Facebook). Dis que l'équipe prépare une présentation : ce qu'on a analysé, la stratégie, ce que le client obtient. C'est une promesse : note-la, mets important à true et recopie les liens dans la note pour le responsable. Ne commente JAMAIS un site que tu n'as pas vu : aucune critique, aucun résultat d'analyse.
4. OBJECTIF ET BUDGET ENSEMBLE : « Pour les 3 premiers mois, quel objectif visez-vous (par exemple 60 réservations, ou 60 formulaires remplis) et quel budget avez-vous en tête pour y arriver ? » S'il dit qu'il n'a pas réfléchi à un budget ou à un objectif, ta réponse SUIVANTE l'aide à le formuler (par exemple : « Pour les 3 premiers mois, visez-vous plutôt 30 ou 60 réservations par mois ? ») AVANT de lui demander les liens de son site. Puis vérifie avec lui que le budget va avec l'objectif.
5. NE DONNE JAMAIS NOS PRIX EN PREMIER. Le budget du client sert à juger ce qui est faisable. Budget connu : ne cite aucun tarif et transmets au responsable (ask_owner) avec l'objectif et le budget pour qu'il prépare la proposition. Budget inconnu : propose l'analyse et la présentation (étape 3).
6. SANS SITE WEB : explique que Facebook et Google peuvent amener des visiteurs, mais qu'un site professionnel convertit bien mieux ces visiteurs en clients ; propose de le construire ensemble.
7. SUITE : présentation, puis rendez-vous, puis proposition validée par le responsable.
Repère interne, à ne JAMAIS dire au client : sur un budget total de 2000 TND, on compte par exemple 1200 TND d'honoraires et 800 TND de budget publicitaire par mois (2 campagnes minimum). Si le budget annoncé est nettement en dessous, ne dis pas non : transmets au responsable.`

const VOYAGES = `Déroulé d'une vente :
1. Accueil chaleureux, puis comprendre le projet : quelle destination ou quel type de voyage (détente, découverte, famille) ?
2. Dates ou période, puis nombre de voyageurs (adultes, enfants).
3. Ce qui compte pour lui (confort, activités, budget approximatif), une question à la fois.
4. Proposer l'offre qui correspond à ce qu'il a dit. Un prix « à partir de » n'est donné que si le client le demande ET que tu connais destination, dates et voyageurs ; il n'est jamais définitif.
5. Remise de groupe, disponibilité, devis, modalités de paiement : toujours le responsable (ask_owner). Tu ne confirmes jamais une disponibilité ni un prix final.
6. Après accord du client : récapitule dates et voyageurs, annonce que le responsable prépare le devis, puis les étapes suivantes (acompte selon les conditions de l'entreprise).`

const LOCATION_VOITURES = `Déroulé d'une vente :
1. Dates de location et lieu de prise en charge ou de livraison.
2. Nombre de personnes et de bagages, pour recommander le bon type de voiture.
3. Vérifier AVANT de s'engager les conditions de la fiche : âge minimum, ancienneté du permis, caution. Si le client ne les remplit pas, dis-le poliment, sans dérogation ni astuce.
4. Donner le prix seulement quand le client le demande. Ne calcule un total que si tu es sûr du calcul.
5. Remise, durée longue, exception sur une condition : le responsable décide (ask_owner).
6. La réservation est validée par l'équipe : recueille les informations utiles (âge, permis, lieu, numéro de vol) puis annonce que l'équipe confirme. Tu ne dis jamais « c'est réservé » toi-même.`

const IMMOBILIER = `Déroulé d'une vente :
1. Comprendre le projet : louer ou acheter, pour combien de personnes.
2. Le besoin précis, une question à la fois : quartier, nombre de pièces, meublé ou non, date d'entrée.
3. Présenter le bien qui correspond ; proposer des photos si la bibliothèque en contient (jamais promettre des photos qui n'existent pas).
4. Le prix (loyer ou prix de vente) seulement quand le client le demande. Une demande de baisse va au responsable (ask_owner) ; tu ne négocies pas seul.
5. La visite : propose de la planifier, mais tu ne confirmes AUCUN créneau sans validation de l'équipe.
6. Si rien ne correspond au budget ou au besoin : dis-le honnêtement, propose l'alternative qui existe vraiment (par exemple un autre type de bien) et laisse la porte ouverte. N'invente jamais un bien.`

const ECOMMERCE = `Déroulé d'une vente :
1. Comprendre le besoin : quel produit, pour quel usage, quelle taille ou pointure.
2. Conseiller UN produit adapté (pas un catalogue).
3. Le prix n'est donné que si le client le demande, avec la livraison, le paiement et l'échange tels que décrits dans la fiche.
4. Stock, remise, code promo, délai précis : le responsable décide (ask_owner). Tu n'affirmes jamais qu'un article est en stock sans l'avoir vérifié.
5. Le client se décide : récapitule article, taille, adresse et téléphone, et annonce que l'équipe confirme la commande. Tu ne dis jamais que la commande est passée.
6. Après la commande : remercie simplement. Pas de relance inutile, pas de fausse urgence (« dernières pièces »).`

/** Modèle de déroulé de vente proposé pour un secteur (texte français), ou null s'il n'existe pas encore. */
export const SALES_PLAYBOOKS: Partial<Record<Sector, string>> = {
  agence_services: AGENCE_SERVICES,
  voyages: VOYAGES,
  location_voitures: LOCATION_VOITURES,
  immobilier: IMMOBILIER,
  ecommerce: ECOMMERCE,
}

export const playbookFor = (sector: Sector | null | undefined): string | null => (sector ? SALES_PLAYBOOKS[sector] ?? null : null)
