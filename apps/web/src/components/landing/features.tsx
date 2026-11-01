import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Handshake,
  KeyRound,
  LayoutDashboard,
  Mail,
  Megaphone,
  Receipt,
  ShieldCheck,
  Store,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react"
import type { ReactNode } from "react"
import { FaInstagram, FaLinkedinIn } from "react-icons/fa6"
import { SiFacebook, SiGmail, SiGoogleanalytics, SiTiktok, SiWhatsapp } from "react-icons/si"
import { useT } from "@/i18n"
import type { TKey } from "@/i18n"
import { Item, Reveal, Stagger } from "./motion"
import { Section } from "./section"
import { SectionHeading } from "./section-heading"

const PAINS: { problem: TKey; solution: TKey }[] = [
  { problem: "lp.why.p1", solution: "lp.why.s1" },
  { problem: "lp.why.p2", solution: "lp.why.s2" },
  { problem: "lp.why.p3", solution: "lp.why.s3" },
  { problem: "lp.why.p4", solution: "lp.why.s4" },
]

export function Why() {
  const t = useT()
  return (
    <Section id="pourquoi" className="border-t">
      <Reveal>
        <SectionHeading eyebrow={t("lp.why.eyebrow")} title={t("lp.why.title")} description={t("lp.why.text")} />
      </Reveal>
      <Stagger className="mx-auto mt-14 grid max-w-5xl gap-5 md:grid-cols-2">
        <Item className="rounded-2xl border bg-card p-6">
          <p className="mb-4 text-sm font-semibold text-muted-foreground">{t("lp.why.before")}</p>
          <ul className="grid gap-4">
            {PAINS.map((p) => (
              <li key={p.problem} className="flex gap-3 text-sm leading-6 text-muted-foreground">
                <XCircle className="mt-0.5 size-4 shrink-0 text-[#6B7B86]" />
                {t(p.problem)}
              </li>
            ))}
          </ul>
        </Item>
        <Item className="rounded-2xl border border-primary/30 bg-primary/5 p-6">
          <p className="mb-4 text-sm font-semibold text-primary">{t("lp.why.after")}</p>
          <ul className="grid gap-4">
            {PAINS.map((p) => (
              <li key={p.solution} className="flex gap-3 text-sm leading-6 text-foreground">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                {t(p.solution)}
              </li>
            ))}
          </ul>
        </Item>
      </Stagger>
    </Section>
  )
}

const FEATURES: { icon: typeof Users; key: string }[] = [
  { icon: UserPlus, key: "leads" },
  { icon: Users, key: "contacts" },
  { icon: Handshake, key: "deals" },
  { icon: CalendarCheck, key: "activities" },
  { icon: Mail, key: "inbox" },
  { icon: Receipt, key: "billing" },
  { icon: BarChart3, key: "results" },
  { icon: ShieldCheck, key: "team" },
  { icon: LayoutDashboard, key: "dashboard" },
]

export function Features() {
  const t = useT()
  return (
    <Section id="fonctionnalites" className="border-t bg-card">
      <Reveal>
        <SectionHeading eyebrow={t("lp.feat.eyebrow")} title={t("lp.feat.title")} description={t("lp.feat.text")} />
      </Reveal>
      <Stagger className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <Item key={f.key} className="rounded-2xl border bg-background p-6">
            <span className="mb-4 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <f.icon className="size-5" />
            </span>
            <h3 className="text-lg font-semibold tracking-tight text-[#17212B] dark:text-white">
              {t(`lp.feat.${f.key}.title` as TKey)}
            </h3>
            <p className="mt-1 text-sm font-medium text-primary">{t(`lp.feat.${f.key}.q` as TKey)}</p>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t(`lp.feat.${f.key}.text` as TKey)}</p>
          </Item>
        ))}
      </Stagger>
      <Integrations />
    </Section>
  )
}

const CHANNELS: { name: string; icon: ReactNode; color: string; text: TKey }[] = [
  { name: "WhatsApp", icon: <SiWhatsapp />, color: "bg-[#25D366]", text: "lp.int.whatsapp" },
  { name: "Gmail", icon: <SiGmail />, color: "bg-[#EA4335]", text: "lp.int.gmail" },
  { name: "Facebook", icon: <SiFacebook />, color: "bg-[#1877F2]", text: "lp.int.meta" },
  { name: "Instagram", icon: <FaInstagram />, color: "bg-[#E4405F]", text: "lp.int.meta" },
  { name: "LinkedIn", icon: <FaLinkedinIn />, color: "bg-[#0A66C2]", text: "lp.int.linkedin" },
  { name: "TikTok", icon: <SiTiktok />, color: "bg-black", text: "lp.int.tiktok" },
  { name: "Google Analytics", icon: <SiGoogleanalytics />, color: "bg-[#E37400]", text: "lp.int.ga" },
  { name: "API", icon: <KeyRound />, color: "bg-[#17212B]", text: "lp.int.api" },
]

function Integrations() {
  const t = useT()
  return (
    <div className="mt-20">
      <Reveal className="mx-auto max-w-2xl text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFE9DA] px-3 py-1 text-xs font-semibold text-[#17212B]">
          <span className="size-1.5 rounded-full bg-primary" />
          {t("lp.int.eyebrow")}
        </span>
        <h3 className="mt-4 text-2xl font-semibold tracking-tight text-[#17212B] dark:text-white">{t("lp.int.title")}</h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("lp.int.text")}</p>
      </Reveal>
      <Stagger className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CHANNELS.map((c) => (
          <Item key={c.name} className="flex gap-3 rounded-2xl border bg-background p-4">
            <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-white [&_svg]:size-5 ${c.color}`}>
              {c.icon}
            </span>
            <div>
              <p className="text-sm font-semibold text-[#17212B] dark:text-white">{c.name}</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{t(c.text)}</p>
            </div>
          </Item>
        ))}
      </Stagger>
    </div>
  )
}

const AUDIENCES: { icon: typeof Users; key: string }[] = [
  { icon: Megaphone, key: "agencies" },
  { icon: Briefcase, key: "services" },
  { icon: Building2, key: "sales" },
  { icon: Store, key: "smb" },
]

export function ForWho() {
  const t = useT()
  return (
    <Section id="pour-qui" className="border-t">
      <Reveal>
        <SectionHeading eyebrow={t("lp.who.eyebrow")} title={t("lp.who.title")} />
      </Reveal>
      <Stagger className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {AUDIENCES.map((a) => (
          <Item key={a.key} className="rounded-2xl border bg-card p-6">
            <a.icon className="mb-4 size-6 text-primary" />
            <h3 className="font-semibold tracking-tight text-[#17212B] dark:text-white">{t(`lp.who.${a.key}` as TKey)}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t(`lp.who.${a.key}.text` as TKey)}</p>
          </Item>
        ))}
      </Stagger>
    </Section>
  )
}

const STEPS = ["1", "2", "3"] as const

export function Steps() {
  const t = useT()
  return (
    <Section id="comment-ca-marche" className="border-t bg-card">
      <Reveal>
        <SectionHeading eyebrow={t("lp.steps.eyebrow")} title={t("lp.steps.title")} />
      </Reveal>
      <Stagger className="mt-14 grid gap-6 md:grid-cols-3">
        {STEPS.map((n) => (
          <Item key={n} className="rounded-2xl border bg-background p-6">
            <span className="mb-4 flex size-9 items-center justify-center rounded-full bg-[#17212B] text-sm font-semibold text-[#FC5F00]">
              {n}
            </span>
            <h3 className="text-lg font-semibold tracking-tight text-[#17212B] dark:text-white">{t(`lp.steps.${n}.title`)}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t(`lp.steps.${n}.text`)}</p>
          </Item>
        ))}
      </Stagger>
    </Section>
  )
}

export function Cta() {
  const t = useT()
  return (
    <section className="bg-[#17212B] py-20 text-center">
      <Reveal className="mx-auto max-w-3xl px-4">
        <h2 className="text-balance text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">{t("lp.cta.title")}</h2>
        <p className="mt-4 text-[#D5DBE0]">{t("lp.cta.text")}</p>
        <a
          href="/signup"
          className="mt-8 inline-flex h-11 items-center rounded-lg bg-[#FC5F00] px-6 text-sm font-semibold text-[#17212B] hover:bg-[#FF7A2B]"
        >
          {t("lp.cta.button")}
        </a>
      </Reveal>
    </section>
  )
}
