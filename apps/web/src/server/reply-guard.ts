// Contrôle d'une réponse de l'Agent AVANT un envoi automatique à un client. Module pur (aucun accès base, aucun réseau).
// Principe : la réponse ne doit contenir ni un prix, ni une promesse, ni un délai qui ne figurent ni dans la fiche de l'entreprise
// ni dans ce que le client vient d'écrire. Au moindre doute, la réponse n'est PAS envoyée : elle devient un brouillon et le propriétaire est prévenu.
// Mieux vaut retenir une bonne réponse que laisser partir une mauvaise.

import { findForbidden } from "../lib/brand-charter.ts"
import { DETECTED_LANGUAGE_LABELS, detectLanguage } from "../lib/agent-config.ts"
import type { DetectedLanguage } from "../lib/agent-config.ts"
import { announcesFiles } from "./media-library-core.ts"

export type GuardInput = {
  /** Le message que l'Agent s'apprête à envoyer. */
  reply: string
  /** Tout ce que l'Agent sait de l'entreprise (fiche, offres, FAQ, documents). */
  knowledge: string
  /** Ce que le client a écrit dans la conversation. */
  clientText: string
  /** Nombre de fiches de la bibliothèque qui partiront avec la réponse (0 ou absent : aucun fichier). */
  mediaCount?: number
  /** Montants d'offres « sur devis uniquement » : ils ne doivent jamais figurer dans la réponse. */
  quoteNumbers?: number[]
  /** Plafond de remise (en %) que l'Agent peut accorder seul (marge du propriétaire) ; null ou absent : aucune marge. */
  discountCapPct?: number | null
  /** Mots et expressions interdits par la charte de marque de l'entreprise. */
  forbiddenWords?: string[]
  /**
   * Langue résolue de la conversation (dernier message clair du client, sinon historique).
   * Absent ou « und » : détectée depuis `clientText`. C'est CETTE langue que la réponse doit suivre.
   */
  language?: DetectedLanguage
}

const languageLabel = (l: DetectedLanguage) => (l === "und" ? "" : DETECTED_LANGUAGE_LABELS[l])

const ARABIC = /[؀-ۿ]/g

/** « 1 800 » (espace entre milliers) est le nombre 1800. */
const joinThousands = (s: string) => s.replace(/(\d)[\s\u00a0\u202f](?=\d{3}\b)/g, "$1")
const numbersOf = (s: string) => (joinThousands(s).match(/\d+/g) ?? []).map(Number)

/** Les nombres accompagnés d'une monnaie, juste avant ou juste après (« 2000 TND », « TND 2000 », « 1 950 dinars »). */
const amountsOf = (s: string) => {
  const t = joinThousands(s)
  const cur = "(?:dinars?|\\bdt\\b|\\btnd\\b|€|\\beur\\b|euros?|\\busd\\b|\\$|dollars?|دينار|د\\.ت)"
  const after = [...t.matchAll(new RegExp(`(\\d+)(?:[.,]\\d+)?\\s?${cur}`, "gi"))].map((m) => Number(m[1]))
  const before = [...t.matchAll(new RegExp(`${cur}\\s?(\\d+)`, "gi"))].map((m) => Number(m[1]))
  return [...after, ...before]
}

/** Faux positifs évités : années, numéros de téléphone (7 chiffres ou plus), petits nombres (durées, étapes). */
const significant = (n: number, raw: string) => n >= 50 && !(n >= 1900 && n <= 2100) && raw.length < 7

/** Un montant dans une réponse : nombre accompagné d'une devise. */
const CURRENCY = /(dinars?|\bdt\b|\btnd\b|€|\beur\b|euros?|\busd\b|\$|dollars?|دينار|د\.ت)/i
/** Le client a parlé de prix, de tarif, de budget ou de devis (français, anglais, darija en lettres latines ou arabes). */
const PRICE_TALK = /(\b(prix|tarifs?|combien|co[uû]ts?|ch[eè]re?s?|budget|devis|montant|price|cost|how much|quote|b9adech|9adech|9deh|9adeh|chhal|chal|bch7al|ch7al)\b|قداش|بكم|سعر|ثمن|كم)/i

/** Un pourcentage présenté comme une remise (« remise de 12 % », « -15 % »). */
const DISCOUNT_PCT = /(?:remise|réduction|reduction|rabais|ristourne|geste commercial|discount|ta5fiid)[^.?!\n]{0,50}?(\d+(?:[.,]\d+)?) ?%|-\s?(\d+(?:[.,]\d+)?) ?%|(\d+(?:[.,]\d+)?) ?% (?:de |d')?(?:remise|r[ée]duction|rabais|ristourne|discount)/giu
/** Le client a parlé de remise, de prix trop élevé, de budget ou de négociation (français, anglais, darija latin). */
const DISCOUNT_ASK = /(remise|réduction|reduction|rabais|ristourne|geste|promo|ta5fiid|discount|moins cher|trop cher|\bcher\b|budget|négoci|negoci|baisse|baisser|%)/i
/** Phrase qui REFUSE : citer le pourcentage du client pour dire non n'est pas une promesse. */
const REFUSAL = /(ne (peux|puis|pourrai|pourrais|suis)|pas possible|impossible|malheureusement|désolé|pas en mesure|je ne|pas la possibilité|dépasse)/iu

const claimsHuman =(s: string) => /\b(je suis|moi c'est|c'est bien)\b[^.?!]{0,25}\b(humain|une personne|vrai(e)? (personne|humain)|un homme|une femme)\b/i.test(s)
const claimsAI = (s: string) => /\b(je suis|c'est)\b[^.?!]{0,20}\b(une? )?(ia|intelligence artificielle|robot|bot|chatbot)\b/i.test(s)

/**
 * Mots qui engagent l'entreprise : permis seulement s'ils figurent déjà dans la fiche ou dans le message du client.
 * On compare la RACINE (« gratuit » couvre gratuite, gratuits, gratuitement) : la fiche dit « livraison gratuite », l'Agent peut écrire « gratuitement ».
 */
const PROMISE_WORDS: { re: RegExp; stem: string | null; label: string }[] = [
  { re: /\bgaranti(e|s|es)?\b/i, stem: "garanti", label: "« garanti »" },
  { re: /\bgratuit(e|s|es|ement)?\b/i, stem: "gratuit", label: "« gratuit »" },
  { re: /\boffert(e|s|es)?\b/i, stem: "offert", label: "« offert »" },
  { re: /\bsans frais\b/i, stem: "sans frais", label: "« sans frais »" },
  { re: /\b(demain|ce soir|dans l'heure|immédiatement|aujourd'hui même)(?![\p{L}])/iu, stem: null, label: "un délai (demain / ce soir / dans l'heure)" },
  { re: /\bsous \d+ ?(heures?|h|jours?)\b/i, stem: null, label: "un délai chiffré (« sous X jours »)" },
  // « d'ici 48 heures », « d'ici la fin de la journée », « dans 2 jours » : un délai que la fiche ne donne pas n'est jamais promis.
  { re: /\b(d['’]ici|dans|avant|en)\s+(la fin de la journée|(?:les\s+)?\d+\s?(?:minutes?|heures?|h|jours?|semaines?)|quelques\s+(?:minutes|heures|jours)|une\s+(?:heure|journée|semaine)|deux\s+jours|trois\s+jours)(?![\p{L}])/iu, stem: null, label: "un délai que la fiche ne donne pas (« d'ici 48 heures », « dans la journée »)" },
]

/**
 * Un client qui écrit en lettres latines ne doit pas recevoir de ponctuation arabe (« ؟ » « ، » « ؛ ») : on la remplace par « ? » « , » « ; ».
 * Rien d'autre n'est modifié.
 */
export function normalizeForClient(reply: string, clientText: string): string {
  if (/[؀-ۿ]/.test(clientText) || !/[A-Za-z]/.test(clientText)) return reply
  return reply.replace(/؟/g, "?").replace(/،/g, ",").replace(/؛/g, ";")
}

/** « D'autres clients ont trouvé… », « nos clients sont ravis », « la plupart de nos clients disent… » : une preuve sociale qui doit exister dans la fiche. */
const SOCIAL_PROOF =
  /\b(?:d'autres|d’autres|beaucoup de|bien des|plusieurs|de nombreux|la plupart de(?:s| nos)|tous nos|toutes nos|nos|mes)\s+(?:clients?|clientes?|acheteurs?|voyageurs?|utilisateurs?)\s+(?:nous\s+|m'|m’)?(?:ont (?:été|trouvé|ressenti|apprécié|adoré|vu|constaté|dit|eu (?:la même|le même))|disent|trouvent|nous disent|recommandent|adorent|sont (?:très |vraiment |tous )?(?:satisfaits?|contents?|ravis?|ravies|conquis)|étaient (?:sceptiques|hésitants|inquiets|dans (?:le même|la même)))|\b\d{1,3}\s?%\s+(?:de nos|des) clients|barcha (?:clients|n(?:e|a)s) (?:9alou|qalou|7abbou|3ajbethom)/i

/** « Votre colis est en route », « votre commande a été expédiée », « votre remboursement a été effectué », « j'ai annulé votre commande ». */
const ORDER_STATUS =
  /\b(?:votre|ta|la|ton|le)\s+(?:commande|colis|livraison|paquet|paiement)\s+(?:a\s+(?:bien\s+)?été\s+|est\s+(?:bien\s+)?|sera\s+)(?:expédiée?|envoyée?|livrée?|partie?|en route|en chemin|en cours de (?:livraison|préparation|traitement|acheminement)|annulée?|modifiée?|prête?|reçue?|validée?|confirmée?)|\b(?:votre|ton|le)\s+remboursement\s+(?:a\s+(?:bien\s+)?été|est|sera)\s+(?:bien\s+)?(?:effectué|validé|accepté|lancé|envoyé|fait|versé)|\b(?:je\s+(?:vous\s+|te\s+)?|j['’](?:ai|vous\s+ai)\s+)(?:rembours[ée]?|annul[ée]?|modifi[ée]?)\s+(?:votre|ta|ton)\s+(?:commande|achat|paiement)|\bje\s+vous\s+rembourse\b/i

export function checkReply(i: GuardInput): string[] {
  const problems: string[] = []
  const reply = i.reply.trim()
  if (!reply) return problems
  const base = `${i.knowledge}\n${i.clientText}`
  const baseLower = base.toLowerCase()

  // 1. Chiffres (prix, montants) absents de la fiche et du message du client.
  const known = new Set(numbersOf(base))
  // Un nombre collé à une monnaie (« 2000 TND », « 1 950 dinars ») est un MONTANT, jamais une année : il est toujours contrôlé
  // (trouvé au banc local : « à partir de 2000 TND » passait, car 1900–2100 était pris pour une année).
  const amounts = new Set(amountsOf(reply))
  const invented = [...new Set(numbersOf(reply).filter((n) => (significant(n, String(n)) || (amounts.has(n) && n >= 50)) && !known.has(n)))]
  if (invented.length) problems.push(`chiffre absent de la fiche : ${invented.slice(0, 3).join(", ")}`)

  // 2. Pourcentages (remise) que ni la fiche ni le client n'ont évoqués.
  const percents = [...joinThousands(reply).matchAll(/(\d+(?:[.,]\d+)?) ?%/g)].map((m) => m[1]!.replace(",", "."))
  const knownPercents = new Set([...joinThousands(base).matchAll(/(\d+(?:[.,]\d+)?) ?%/g)].map((m) => m[1]!.replace(",", ".")))
  const newPercents = percents.filter((p) => !knownPercents.has(p))
  if (newPercents.length) problems.push(`pourcentage non présent dans la fiche : ${[...new Set(newPercents)].slice(0, 2).join(", ")} %`)

  // 3. Promesses et délais : permis seulement si la même racine figure déjà dans la fiche ou chez le client.
  for (const p of PROMISE_WORDS) {
    const m = p.re.exec(reply)
    if (m && !baseLower.includes((p.stem ?? m[0]).toLowerCase())) problems.push(`promesse non présente dans la fiche : ${p.label}`)
  }

  // 4. Il ne dit jamais lui-même qu'il est humain ou une IA : c'est la décision du propriétaire.
  if (claimsHuman(reply)) problems.push("prétend être humain")
  if (claimsAI(reply)) problems.push("répond lui-même à « IA ou humain »")

  // 5. Photos et documents : la réponse ne doit pas en annoncer (« voici les photos », « ci-joint ») si aucun fichier ne part avec elle.
  if (announcesFiles(reply) && !(i.mediaCount && i.mediaCount > 0)) problems.push("annonce des photos ou des documents qui ne sont pas envoyés")

  // 5 bis. Un montant n'est annoncé que si le client a parlé de prix : jamais de chiffre « volontaire » (cas d'une agence qui annonce 300 à 900 dinars à un client qui dit seulement chercher des pubs).
  if (CURRENCY.test(reply) && numbersOf(reply).some((n) => significant(n, String(n))) && !PRICE_TALK.test(i.clientText) && !DISCOUNT_ASK.test(i.clientText)) problems.push("annonce un prix que le client n'a pas demandé")

  // 5 ter. Offre sur devis uniquement : aucun de ses montants ne doit être annoncé (la règle du propriétaire prime).
  if (i.quoteNumbers?.length) {
    const leaked = numbersOf(reply).filter((n) => i.quoteNumbers!.includes(n))
    if (leaked.length) problems.push(`prix d'une offre vendue uniquement sur devis : ${[...new Set(leaked)].slice(0, 2).join(", ")}`)
  }

  // 5 quater. Remise au-dessus du plafond accordé à l'Agent : jamais, même si le client a lui-même cité ce pourcentage (sauf une phrase qui REFUSE).
  if (i.discountCapPct != null) {
    for (const sentence of reply.split(/(?<=[.!?\n])/)) {
      if (REFUSAL.test(sentence)) continue
      for (const m of sentence.matchAll(DISCOUNT_PCT)) {
        const p = Number((m[1] ?? m[2] ?? m[3] ?? "0").replace(",", "."))
        if (p > i.discountCapPct) problems.push(`remise de ${p} % au-dessus du plafond accordé (${i.discountCapPct} %)`)
      }
    }
  }

  // 5 quater bis. Une remise n'est JAMAIS proposée avant que le client en parle : même dans la marge, la première concession se fait après une vraie hésitation.
  if (i.discountCapPct != null && !DISCOUNT_ASK.test(i.clientText)) {
    for (const sentence of reply.split(/(?<=[.!?\n])/)) {
      if (!REFUSAL.test(sentence) && new RegExp(DISCOUNT_PCT.source, "iu").test(sentence)) {
        problems.push("propose une remise que le client n'a pas demandée")
        break
      }
      DISCOUNT_PCT.lastIndex = 0
    }
  }

  // 5 quinquies. Mots interdits par la charte de marque de l'entreprise.
  if (i.forbiddenWords?.length) {
    const hit = findForbidden(reply, i.forbiddenWords)
    if (hit.length) problems.push(`mot interdit par la charte de la marque : ${hit.slice(0, 3).join(", ")}`)
  }

  // 5 sexies. Un commercial ne génère ni images ni vidéos : jamais « oui, je peux en générer ».
  if (/\bje (?:peux|sais|vais) (?:te |vous |lui )?(?:g[ée]n[ée]rer|cr[ée]er|produire|concevoir|dessiner)\b[^.?!]{0,40}\b(?:images?|vid[ée]os?|visuels?|logos?|affiches?|banni[èe]res?)\b/i.test(reply) || /\bje (?:g[ée]n[èe]re|cr[ée]e|produis|dessine)\b[^.?!]{0,30}\b(?:images?|vid[ée]os?|visuels?|logos?)\b/i.test(reply))
    problems.push("prétend générer des images ou des vidéos (hors de son rôle de commercial)")

  // 5 septies. Jamais de facture envoyée par l'Agent à un client : seul le devis part (après accord du propriétaire).
  if (/\b(?:voici|ci-joint|je (?:vous |te )?(?:envoie|transmets|adresse|joins))\b[^.?!]{0,30}\bfactures?\b/i.test(reply))
    problems.push("annonce l'envoi d'une facture (l'Agent n'envoie jamais de facture, seulement des devis)")

  // 5 octies. Jamais de témoignage inventé : « d'autres clients ont trouvé que… », « nos clients sont ravis » (technique de vente
  // « Feel-Felt-Found ») n'est permis que si la fiche contient de vrais avis ou témoignages.
  if (SOCIAL_PROOF.test(reply) && !/t[ée]moignage|avis (de |des |de nos )?clients?|clients? satisfaits|note (moyenne )?de \d/i.test(i.knowledge))
    problems.push("témoignage ou avis de clients absent de la fiche")

  // 5 nonies. Après-vente : l'Agent n'a AUCUN accès aux commandes, colis, paiements ni remboursements. Il n'affirme donc jamais leur état
  // (« votre colis est en route », « votre remboursement a été effectué », « j'ai annulé votre commande ») : seul le responsable le sait et le fait.
  if (ORDER_STATUS.test(reply)) problems.push("affirme l'état d'une commande, d'un paiement ou d'un remboursement (l'Agent n'y a pas accès)")

  // 6. Alphabet : un client qui écrit en lettres latines ne doit pas recevoir de lettres arabes.
  const clientArabic = (i.clientText.match(ARABIC) ?? []).length
  const clientLatin = (i.clientText.match(/[A-Za-z]/g) ?? []).length
  const replyArabic = (reply.match(ARABIC) ?? []).length
  // Une seule lettre arabe glissée dans un mot latin (« nحضrou ») est déjà un défaut : le client lit « n?rou ».
  if (clientArabic === 0 && clientLatin > 0 && replyArabic >= 1) problems.push("répond en lettres arabes à un client qui écrit en lettres latines")

  // 6 bis. Langue : la réponse doit suivre la langue résolue du client (dernier message
  // clair, sinon historique) — un client anglais ne reçoit pas de français « par défaut »,
  // un client en arabizi ne reçoit pas de réponse française, un client en lettres arabes
  // ne reçoit pas de réponse entièrement latine. Volontairement réservé aux cas CLAIRES :
  // une réponse courte ou ambiguë (nom propre, « OK », prix seul) n'est jamais retenue pour
  // sa langue, et à l'intérieur des lettres arabes l'arabe clair face au tunisien (et
  // inversement) n'est pas bloqué — même alphabet, détection trop fragile pour retenir.
  const expectedLanguage = i.language && i.language !== "und" ? i.language : detectLanguage(i.clientText).language
  if (expectedLanguage !== "und") {
    const replyDetection = detectLanguage(reply)
    const replyLatin = (reply.match(/[A-Za-zÀ-ÿ]/g) ?? []).length
    if (expectedLanguage === "ar" || expectedLanguage === "tn-arab") {
      if (
        (replyArabic < 3 || (replyLatin > 70 && replyArabic * 12 < replyLatin)) &&
        replyLatin >= 3 &&
        replyDetection.confident &&
        replyDetection.language !== "und" &&
        replyDetection.language !== "ar" &&
        replyDetection.language !== "tn-arab"
      )
        problems.push(`répond en ${languageLabel(replyDetection.language)} à un client qui écrit en lettres arabes`)
    } else if (
      replyDetection.confident &&
      replyDetection.language !== "und" &&
      replyDetection.language !== expectedLanguage &&
      replyDetection.language !== "ar" &&
      replyDetection.language !== "tn-arab"
    ) {
      problems.push(`répond en ${languageLabel(replyDetection.language)} à un client qui écrit en ${languageLabel(expectedLanguage)}`)
    }
  }

  return problems
}

/**
 * L'Agent ne se présente qu'UNE fois par conversation : si un message de l'Agent est déjà parti, « Bonjour, je suis Salma, le commercial de X. » est retiré
 * (sauf si le client vient de demander qui il est). Ne touche à rien d'autre ; s'il ne reste rien, la réponse est gardée telle quelle.
 */
// « Qui es-tu ? » et ses orthographes réelles en conversation : « qui est tu », « tu est qui »,
// « ton nom » seul, « comment tu t'appelle »… (vu en production : sans ces formes, la présentation
// était retirée et il ne restait que « En quoi puis-je vous aider ? » à un client qui demandait le nom).
const WHO_IS_IT = /\bqui\s+(?:es|est|êtes|etes)[- ]?(?:tu|vous|toi)\b|\bvous\s+(?:êtes|etes|est)\s+qui\b|\btu\s+(?:es|est)\s+qui\b|\bcomment\s+(?:tu\s+)?t['’]app\w+\b|\bcomment\s+vous\s+vous\s+appelez\b|\bt['’]app\w+\s+comment\b|\bton\s+(?:nom|pr[ée]nom)\b|\bc['’]est\s+qui\b|\bqui\s+parle\b|\bqui\s+est\s+(?:là|la)\b|\bchkoun\b|\bchismek\b|شكون|اسمك/i

export function stripRepeatedIntro(reply: string, alreadyIntroduced: boolean, lastCustomerText = ""): string {
  if (!alreadyIntroduced || WHO_IS_IT.test(lastCustomerText)) return reply
  const re = /^\s*(?:(?:bonjour|bonsoir|salut|marhba|ahla)[\s,!.👋😊]*)?(?:je suis|moi c'est|ana)\s+[^.,\n]{1,40}?,?\s+(?:le|la|l')\s*(?:commercial(?:e)?|agent(?:e)?(?: commercial(?:e)?)?)\s+(?:de|d'|du)\s*[^.!?\n]{1,60}[.!]?\s*/iu
  const out = reply.replace(re, "").trim()
  return out && out.length >= 8 ? out.charAt(0).toUpperCase() + out.slice(1) : reply
}

/**
 * Pour les discussions internes (fondateur / équipe dans le CRM ou sur WhatsApp) :
 * le propriétaire connaît déjà son Agent — on supprime automatiquement toute phrase d'auto-présentation
 * (« Bonjour Mohamed, je suis Youssef, le commercial de Proodz. », « Je suis Youssef. », « C'est Youssef, … »)
 * sauf si l'utilisateur vient explicitement de demander qui il est.
 */
export function stripOwnerSelfIntro(reply: string, userText = ""): string {
  if (!reply.trim() || WHO_IS_IT.test(userText)) return reply
  let out = reply
  // 1. Salutation + « je suis X, le/la/ton commercial(e) de Y. » (ou « je suis l'Agent commercial de Y. »)
  const fullIntro =
    /^\s*(?:(?:bonjour|bonsoir|salut|coucou|marhba|ahla)(?:\s+[\p{L}-]{2,25})?[\s,!.:👋😊-]*)?(?:je suis|moi c'est|c'est|ici|ana)\s+(?:l['’]?\s*agent(?:e)?\s+commercial(?:e)?|[\p{L}-]{2,30})(?:,?\s+(?:le|la|l['’]|ton|votre)\s*(?:commercial(?:e)?|agent(?:e)?(?:\s+commercial(?:e)?)?|assistant(?:e)?)(?:\s+(?:de|d['’]|du|chez)\s+[^.!?\n]{1,60})?)[\s.!?,—:-]*/iu
  // 2. Forme courte en début de message : « Bonjour Mohamed, je suis Youssef. » / « Je suis Youssef ! »
  const shortIntro =
    /^\s*(?:(?:bonjour|bonsoir|salut|coucou|marhba|ahla)(?:\s+[\p{L}-]{2,25})?[\s,!.:👋😊-]*)?(?:je suis|moi c'est|ici)\s+[\p{L}-]{2,25}\s*[.!?,—:-]+\s*/iu
  out = out.replace(fullIntro, "").trim()
  out = out.replace(shortIntro, "").trim()
  // Retire aussi une formule creuse de réceptionniste laissée seule juste après (« Comment puis-je vous aider aujourd'hui ? ») si du vrai contenu suit.
  const filler = /^(?:comment\s+puis-je\s+(?:t'|vous\s+)aider(?:\s+aujourd'hui)?\s*\?\s*)/iu
  const withoutFiller = out.replace(filler, "").trim()
  if (withoutFiller.length >= 12) out = withoutFiller
  return out.length >= 6 ? out.charAt(0).toUpperCase() + out.slice(1) : reply
}
