import { Building2, CalendarCheck, Handshake, LayoutDashboard, Mail, Users } from "lucide-react"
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
            <h3 className="text-lg font-semibold tracking-tight text-[#101B3D] dark:text-white">{f.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{f.text}</p>
          </Item>
        ))}
      </Stagger>
      <Reveal className="mt-10 flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">
        <span className="rounded-full bg-[#FFF3C4] px-2 py-0.5 text-xs font-semibold text-[#101B3D]">Prochainement</span>
        <span>Connexion à WhatsApp et à l'e-mail, et assistance par IA avec validation humaine.</span>
      </Reveal>
    </Section>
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
            <span className="mb-4 flex size-9 items-center justify-center rounded-full bg-[#101B3D] text-sm font-semibold text-[#F6C945]">
              {s.n}
            </span>
            <h3 className="text-lg font-semibold tracking-tight text-[#101B3D] dark:text-white">{s.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{s.text}</p>
          </Item>
        ))}
      </Stagger>
    </Section>
  )
}

export function Cta() {
  return (
    <section className="bg-[#101B3D] py-20 text-center">
      <Reveal className="mx-auto max-w-3xl px-4">
        <h2 className="text-balance text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">
          Chaque conversation devient une opportunité suivie.
        </h2>
        <p className="mt-4 text-[#DCE3F2]">Créez votre espace Flowproodz et gardez le contrôle de vos relations clients.</p>
        <a
          href="/login"
          className="mt-8 inline-flex h-11 items-center rounded-lg bg-[#F6C945] px-6 text-sm font-semibold text-[#101B3D] hover:bg-[#f8d261]"
        >
          Créer mon espace
        </a>
      </Reveal>
    </section>
  )
}
