import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { CopyIcon, DownloadIcon, ShieldCheckIcon } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Field, Pill, SelectNative } from "@/components/crm/kit"
import { PasswordInput } from "@/components/crm/password-input"
import { toast } from "@/components/toast"
import { useI18n } from "@/i18n"
import type { TKey } from "@/i18n"
import { errorMessage, formatDateTime } from "@/lib/format"
import { AUDIT_GROUPS } from "@/lib/audit"
import { confirmTwoFactor, disableTwoFactor, getTwoFactorStatus, listAuditLog, newBackupCodes, startTwoFactor } from "@/server/security"

/** Codes de secours : à garder hors du téléphone (copier ou télécharger). */
function BackupCodes({ codes }: { codes: string[] }) {
  const { t } = useI18n()
  const text = codes.join("\n")
  return (
    <div className="grid gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3" data-testid="twofa-backup">
      <p className="text-sm font-medium">{t("twofa.backupTitle")}</p>
      <p className="text-xs text-muted-foreground">{t("twofa.backupHint")}</p>
      <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(text).then(() => toast.ok(t("twofa.copied")))}>
          <CopyIcon /> {t("twofa.copy")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            const a = document.createElement("a")
            a.href = URL.createObjectURL(new Blob([`Flowproodz CRM — codes de secours\n\n${text}\n`], { type: "text/plain" }))
            a.download = "flowproodz-codes-de-secours.txt"
            a.click()
          }}
        >
          <DownloadIcon /> {t("twofa.download")}
        </Button>
      </div>
    </div>
  )
}

/** Double authentification : activer (QR code + 1er code), codes de secours, désactiver. */
export function TwoFactorBlock() {
  const { t } = useI18n()
  const [status, setStatus] = useState<{ enabled: boolean; demo: boolean } | null>(null)
  const [step, setStep] = useState<"idle" | "password" | "scan" | "disable" | "codes">("idle")
  const [password, setPassword] = useState("")
  const [setup, setSetup] = useState<{ qr: string; secret: string; backupCodes: string[] } | null>(null)
  const [code, setCode] = useState("")
  const [codes, setCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => getTwoFactorStatus().then(setStatus)
  useEffect(() => {
    void load()
  }, [])
  const go = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  if (!status) return null
  const reset = () => {
    setStep("idle")
    setPassword("")
    setCode("")
  }

  return (
    <div className="grid max-w-xl gap-3 border-t pt-5" data-testid="twofa">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <ShieldCheckIcon className="size-4 text-primary" /> {t("twofa.title")}
        </h3>
        <Pill tone={status.enabled ? "green" : "neutral"}>{status.enabled ? t("twofa.on") : t("twofa.off")}</Pill>
      </div>
      <p className="text-sm text-muted-foreground">{t("twofa.hint")}</p>

      {status.demo ? (
        <p className="text-sm text-muted-foreground">{t("twofa.demo")}</p>
      ) : step === "idle" ? (
        <div className="flex flex-wrap gap-2">
          {status.enabled ? (
            <>
              <Button variant="outline" onClick={() => setStep("codes")}>
                {t("twofa.newCodes")}
              </Button>
              <Button variant="outline" onClick={() => setStep("disable")} data-testid="twofa-disable">
                {t("twofa.disable")}
              </Button>
            </>
          ) : (
            <Button onClick={() => setStep("password")} data-testid="twofa-enable">
              {t("twofa.enable")}
            </Button>
          )}
        </div>
      ) : step === "password" || step === "disable" || step === "codes" ? (
        <form
          className="grid gap-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            void go(async () => {
              if (step === "password") {
                setSetup(await startTwoFactor({ data: { password } }))
                setStep("scan")
              } else if (step === "disable") {
                await disableTwoFactor({ data: { password } })
                toast.ok(t("twofa.disabled"))
                reset()
                await load()
              } else {
                setCodes((await newBackupCodes({ data: { password } })).backupCodes)
                reset()
              }
            })
          }}
        >
          <Field label={t("twofa.password")} htmlFor="twofa-pw">
            <PasswordInput id="twofa-pw" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} variant={step === "disable" ? "destructive" : "default"}>
              {step === "disable" ? t("twofa.disable") : t("twofa.continue")}
            </Button>
            <Button type="button" variant="ghost" onClick={reset}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : (
        setup && (
          <form
            className="grid gap-4"
            data-testid="twofa-setup"
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              void go(async () => {
                await confirmTwoFactor({ data: { code: code.replace(/\s/g, "") } })
                toast.ok(t("twofa.enabled"))
                setCodes(setup.backupCodes)
                setSetup(null)
                reset()
                await load()
              })
            }}
          >
            <ol className="grid list-decimal gap-1 pl-5 text-sm">
              <li>{t("twofa.s1")}</li>
              <li>{t("twofa.s2")}</li>
              <li>{t("twofa.s3")}</li>
            </ol>
            <div className="flex flex-wrap items-center gap-4">
              {/* QR code généré par le serveur (SVG) */}
              <div className="size-[200px] rounded-lg border bg-white p-1" aria-label={t("twofa.qr")} role="img" dangerouslySetInnerHTML={{ __html: setup.qr }} />
              <div className="grid min-w-0 gap-1 text-xs">
                <p className="text-muted-foreground">{t("twofa.manual")}</p>
                <code className="rounded bg-muted px-2 py-1 font-mono break-all" data-testid="twofa-secret">
                  {setup.secret}
                </code>
              </div>
            </div>
            <Field label={t("twofa.code")} htmlFor="twofa-confirm">
              <Input id="twofa-confirm" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="w-36" value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>
                {t("twofa.activate")}
              </Button>
              <Button type="button" variant="ghost" onClick={reset}>
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        )
      )}
      {codes && <BackupCodes codes={codes} />}
    </div>
  )
}

/** Journal des actions de l'espace : qui a fait quoi, quand, depuis quelle adresse. */
export function AuditSection() {
  const { t } = useI18n()
  const [group, setGroup] = useState("")
  const [q, setQ] = useState("")
  const [data, setData] = useState<Awaited<ReturnType<typeof listAuditLog>> | null>(null)
  const [error, setError] = useState("")
  const load = (before?: string) =>
    listAuditLog({ data: { group: (group || undefined) as (typeof AUDIT_GROUPS)[number] | undefined, q: q || undefined, before } })
      .then((r) => setData((d) => (before && d ? { rows: [...d.rows, ...r.rows], more: r.more } : r)))
      .catch((e) => setError(errorMessage(e)))
  useEffect(() => {
    const id = setTimeout(() => void load(), 250)
    return () => clearTimeout(id)
  }, [group, q])
  if (error) return <p className="text-sm text-muted-foreground">{error}</p>
  return (
    <div className="grid gap-3" data-testid="audit">
      <div className="flex flex-wrap gap-2">
        <SelectNative
          ariaLabel={t("audit.filter")}
          className="w-56"
          value={group}
          placeholder={t("audit.all")}
          options={AUDIT_GROUPS.map((g) => ({ value: g, label: t(`audit.group.${g}` as TKey) }))}
          onChange={setGroup}
        />
        <Input aria-label={t("audit.search")} placeholder={t("audit.search")} className="w-64 max-w-full" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!data ? null : data.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("audit.empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {data.rows.map((r) => (
            <li key={r.id} className="grid gap-0.5 px-3 py-2 text-sm sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-3" data-testid="audit-row">
              <span className="text-xs text-muted-foreground tabular-nums">{formatDateTime(r.at)}</span>
              <span className="min-w-0">
                <span className="font-medium">{r.user || t("audit.system")}</span> — {r.summary}
                {r.ip && <span className="ml-2 text-xs text-muted-foreground">{r.ip}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data?.more && (
        <Button variant="outline" className="w-fit" onClick={() => void load(new Date(data.rows[data.rows.length - 1]!.at).toISOString())}>
          {t("audit.more")}
        </Button>
      )}
    </div>
  )
}
