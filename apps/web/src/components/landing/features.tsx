import { Building2, CalendarCheck, Handshake, LayoutDashboard, Mail, MessageCircle, ShieldCheck, Sparkles, Users } from "lucide-react"
import { Item, Reveal, Stagger } from "./motion"
import { Section } from "./section"
import { SectionHeading } from "./section-heading"

const FEATURES = [
  {
    icon: Users,
    title: "Contacts toujours à jour",
    text: "Une fiche claire par contact : coordonnées, entreprise, statut, opportunités et activités liées. Recherche instantanée.",
  },
  {
    icon: Building2,
    title: "Entreprises et interlocuteurs",
    text: "Regroupez les contacts par entreprise et retrouvez en un coup d'œil toutes les affaires et échanges en cours.",
  },
  {
    icon: Handshake,
    title: "Pipeline visuel",
    text: "Faites glisser chaque opportunité de Prospect à Gagnée. Les montants et les totaux par étape se mettent à jour seuls.",
  },
  {
    icon: CalendarCheck,
    title: "Activités et relances",
    text: "Tâches, appels, rendez-vous et notes. Vous voyez ce qui est à faire aujourd'hui, à venir ou en retard.",
  },
  {
    icon: Mail,
    title: "Inbox d'équipe",
    text: "Consignez chaque échange, assignez-le à un collègue, définissez sa priorité et marquez-le résolu.",
  },
  {
    icon: LayoutDashboard,
    title: "Tableau de bord utile",
    text: "Valeur du pipeline, chiffre d'affaires gagné, taux de réussite, activités en retard : des chiffres réels, sans fioritures.",
  },
]

export function Features() {
  return (
    <Section id="fonctionnalites" className="border-t bg-card">
      <Reveal>
        <SectionHeading
          eyebrow="Fonctionnalités"
          title="Tout ce qu'il faut pour suivre vos clients."
          description="Simple, fluide et humain : chaque écran répond à une seule question, « que dois-je faire maintenant ? »."
        />
      </Reveal>
      <Stagger className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <Item key={f.title} className="rounded-2xl border bg-background p-6">
            <span className="mb-4 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <f.icon className="size-5" />
            </span>
            <h3 className="text-lg font-semibold tracking-tight text-[#17212B] dark:text-white">{f.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{f.text}</p>
          </Item>
        ))}
      </Stagger>
      <ComingSoon />
    </Section>
  )
}

const SOON = [
  {
    icon: MessageCircle,
    title: "WhatsApp",
    text: "Recevez et répondez aux messages de vos clients depuis la fiche contact, sans quitter Flowproodz.",
  },
  {
    icon: Mail,
    title: "E-mail",
    text: "Synchronisez vos boîtes e-mail : chaque échange est rattaché au bon contact et à la bonne affaire.",
  },
  {
    icon: Sparkles,
    title: "Assistant IA",
    text: "Des réponses suggérées et des résumés d'échanges, toujours validés par votre équipe avant l'envoi.",
    note: "Validation humaine",
  },
] as const

function ComingSoon() {
  return (
    <div className="mt-16">
      <Reveal className="mx-auto max-w-2xl text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFE9DA] px-3 py-1 text-xs font-semibold text-[#17212B]">
          <span className="size-1.5 rounded-full bg-primary" />
          Prochainement
        </span>
        <h3 className="mt-4 text-2xl font-semibold tracking-tight text-[#17212B] dark:text-white">
          Vos canaux de conversation, au même endroit.
        </h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Nous préparons la connexion à vos canaux. En attendant, l'Inbox vous permet déjà de consigner et suivre chaque échange.
        </p>
      </Reveal>
      <Stagger className="mt-8 grid gap-5 md:grid-cols-3">
        {SOON.map((c) => (
          <Item key={c.title} className="relative rounded-2xl border border-dashed border-[#6B7B86]/40 bg-background p-6">
            <span className="mb-4 flex size-11 items-center justify-center rounded-xl bg-[#17212B] text-primary">
              <c.icon className="size-5" />
            </span>
            <div className="flex items-center gap-2">
              <h4 className="text-lg font-semibold tracking-tight text-[#17212B] dark:text-white">{c.title}</h4>
              <span className="rounded-full bg-[#FFE9DA] px-2 py-0.5 text-[11px] font-semibold text-[#17212B]">Bientôt</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{c.text}</p>
            {"note" in c && (
              <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[#17212B] dark:text-white">
                <ShieldCheck className="size-3.5 text-primary" />
                {c.note}
              </p>
            )}
          </Item>
        ))}
      </Stagger>
    </div>
  )
}

const STEPS = [
  { n: "1", title: "Créez votre espace", text: "Un compte propriétaire, le nom de votre entreprise, et c'est prêt en moins d'une minute." },
  { n: "2", title: "Ajoutez vos clients", text: "Saisissez vos entreprises et vos contacts, puis invitez vos collègues depuis la page Équipe." },
  { n: "3", title: "Suivez chaque affaire", text: "Créez vos opportunités, planifiez les relances et laissez le tableau de bord vous guider." },
]

export function Steps() {
  return (
    <Section id="comment-ca-marche">
      <Reveal>
        <SectionHeading eyebrow="Comment ça marche" title="Opérationnel en trois étapes." />
      </Reveal>
      <Stagger className="mt-14 grid gap-6 md:grid-cols-3">
        {STEPS.map((s) => (
          <Item key={s.n} className="rounded-2xl border bg-card p-6">
            <span className="mb-4 flex size-9 items-center justify-center rounded-full bg-[#17212B] text-sm font-semibold text-[#FC5F00]">
              {s.n}
            </span>
            <h3 className="text-lg font-semibold tracking-tight text-[#17212B] dark:text-white">{s.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{s.text}</p>
          </Item>
        ))}
      </Stagger>
    </Section>
  )
}

export function Cta() {
  return (
    <section className="bg-[#17212B] py-20 text-center">
      <Reveal className="mx-auto max-w-3xl px-4">
        <h2 className="text-balance text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">
          Chaque conversation devient une opportunité suivie.
        </h2>
        <p className="mt-4 text-[#D5DBE0]">Créez votre espace Flowproodz et gardez le contrôle de vos relations clients.</p>
        <a
          href="/signup"
          className="mt-8 inline-flex h-11 items-center rounded-lg bg-[#FC5F00] px-6 text-sm font-semibold text-[#17212B] hover:bg-[#FF7A2B]"
        >
          Créer mon espace
        </a>
      </Reveal>
    </section>
  )
}
