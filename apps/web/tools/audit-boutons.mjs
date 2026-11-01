import { chromium } from "playwright-core"
import { execSync } from "node:child_process"
import { writeFileSync } from "node:fs"

const BASE = process.env.BASE || "http://localhost:4070"
const DB = process.env.DB || "flowproodz_audit"
const only = process.env.ONLY ? process.env.ONLY.split(",") : null
const psql = (sql) => execSync(`docker exec -i flowproodz-v2-db psql -U flowproodz -d ${DB} -At -v ON_ERROR_STOP=1`, { input: sql }).toString().trim()

const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR", acceptDownloads: true })
let page = await ctx.newPage()
page.setDefaultTimeout(8000)
const settle = async () => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(500) }

// --- compte + données de test ---
await page.goto(BASE + "/login"); await settle()
await page.getByLabel("Votre nom", { exact: true }).fill("Audit Robot")
await page.getByLabel("Nom de l'entreprise", { exact: true }).fill("Audit SARL")
await page.getByLabel("E-mail", { exact: true }).fill("audit@test.test")
await page.getByLabel("Mot de passe", { exact: true }).fill("MotDePasse-123")
await page.getByLabel("Confirmez le mot de passe", { exact: true }).fill("MotDePasse-123")
await page.getByRole("button", { name: "Créer mon espace" }).click()
await page.waitForURL("**/dashboard"); await settle()
psql(`DO $$ DECLARE o text; u text; BEGIN
 SELECT id INTO o FROM organization LIMIT 1; SELECT id INTO u FROM "user" LIMIT 1;
 INSERT INTO company(id,organization_id,name,website) VALUES ('co1',o,'Atelier Lumière','atelier.example');
 INSERT INTO contact(id,organization_id,first_name,last_name,email,company_id,status) VALUES ('ct1',o,'Camille','Delmas','camille@atelier.example','co1','actif');
 INSERT INTO deal(id,organization_id,name,amount,stage,probability,contact_id,company_id,source) VALUES ('dl1',o,'Contrat de maintenance',9800,'Proposition',50,'ct1','co1','Sortant');
 INSERT INTO activity(id,organization_id,type,title,due_date,contact_id) VALUES ('ac1',o,'Appel','Relancer Camille',now()+interval '3 hours','ct1');
 INSERT INTO conversation(id,organization_id,contact_id,channel,subject,assigned_to) VALUES ('cv1',o,'ct1','E-mail','Question contrat',u);
 INSERT INTO message(id,conversation_id,content,author_name) VALUES ('ms1','cv1','Bonjour','Camille');
 INSERT INTO billing_settings(organization_id,legal_name) VALUES (o,'Audit SARL') ON CONFLICT DO NOTHING;
 INSERT INTO invoice(id,organization_id,number,status,client_name,issue_date,due_date,currency,subtotal,tax_total,total,share_token) VALUES ('iv1',o,'FAC-2026-0001','sent','Atelier Lumière','2026-10-01','2026-11-01','TND',100,19,119,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
 INSERT INTO invoice_item(id,invoice_id,position,description,quantity,unit_price,tax_rate) VALUES ('it1','iv1',0,'Prestation',1,100,19);
END $$;`)

const ROUTES = [
  "/dashboard", "/reports", "/leads", "/leads/pipeline", "/leads/new", "/contacts", "/contacts/ct1", "/companies", "/companies/co1",
  "/deals", "/deals/pipeline", "/activities", "/calendar", "/inbox", "/team",
  "/settings?section=profile", "/settings?section=security", "/settings?section=appearance", "/settings?section=workspace", "/settings?section=data",
  "/billing", "/billing/new", "/billing/revenue", "/billing/settings", "/billing/iv1", "/integrations", "/admin",
].filter((r) => !only || only.some((o) => r.startsWith(o)))

const SELECTOR = 'button, a[href], [role=button], [role=tab], [role=radio], [role=menuitem], [role=checkbox], [role=switch], summary'
const SKIP = /déconnecter|sign out|log ?out/i
const WRITE = /créer|create|enregistrer|save|ajouter|add |ajout|supprimer|delete|archiv|envoyer|send|modifier|edit|update|appliquer|import/i
const report = []

for (const route of ROUTES) {
  await page.goto(BASE + route); await settle()
  const count = await page.locator(SELECTOR).count()
  const info = { route, total: count, noEffect: [], localOnly: [], broken: [], ok: 0, skipped: 0 }
  for (let i = 0; i < count; i++) {
    // Un navigateur qui recharge des centaines de fois la même page finit par saturer sa mémoire : on le renouvelle régulièrement.
    if (i > 0 && i % 15 === 0) { const old = page; page = await ctx.newPage(); page.setDefaultTimeout(8000); await old.close().catch(() => {}) }
    await page.goto(BASE + route); await settle()
    const el = page.locator(SELECTOR).nth(i)
    if (!(await el.count())) { info.skipped++; continue }
    const label = ((await el.getAttribute("aria-label")) || (await el.innerText().catch(() => "")) || (await el.getAttribute("title")) || (await el.getAttribute("href")) || `#${i}`).replace(/\s+/g, " ").trim().slice(0, 50)
    const href = await el.getAttribute("href")
    if (SKIP.test(label) || !(await el.isVisible().catch(() => false)) || (await el.isDisabled().catch(() => false)) || (href && /^(mailto:|tel:|https?:\/\/(?!localhost))/.test(href))) { info.skipped++; continue }
    let requests = 0, downloaded = false, error = null
    const onReq = (r) => { if (/_serverFn|\/api\//.test(r.url()) && r.method() !== "OPTIONS") requests++ }
    const onDl = () => { downloaded = true }
    const onErr = (e) => { error = e.message.slice(0, 120) }
    page.on("request", onReq); page.on("download", onDl); page.on("pageerror", onErr)
    const before = page.url()
    await page.evaluate(() => {
      window.__mut = 0
      window.__obs?.disconnect()
      window.__obs = new MutationObserver((m) => { window.__mut += m.filter((x) => !(x.target instanceof Element && x.target.closest?.("[data-slot=tooltip-content]"))).length })
      window.__obs.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
    })
    try { await el.click({ timeout: 4000, trial: false }) } catch (e) { info.broken.push(`${label} → clic impossible`); page.off("request", onReq); page.off("download", onDl); page.off("pageerror", onErr); continue }
    await page.waitForTimeout(900)
    const mut = await page.evaluate(() => window.__mut ?? 0)
    page.off("request", onReq); page.off("download", onDl); page.off("pageerror", onErr)
    const navigated = page.url() !== before
    const effect = navigated || mut > 0 || requests > 0 || downloaded
    if (error) info.broken.push(`${label} → erreur : ${error}`)
    else if (!effect) info.noEffect.push(label)
    else {
      info.ok++
      if (requests === 0 && !navigated && !downloaded && WRITE.test(label)) info.localOnly.push(label)
    }
  }
  report.push(info)
  console.log(`${route.padEnd(30)} ${String(info.total).padStart(3)} éléments | ${info.ok} OK | ${info.noEffect.length} sans effet | ${info.localOnly.length} local seulement | ${info.broken.length} en erreur`)
}

writeFileSync("audit-report.json", JSON.stringify(report, null, 1))
let tot = 0, none = 0, local = 0, broken = 0
for (const r of report) { tot += r.total; none += r.noEffect.length; local += r.localOnly.length; broken += r.broken.length }
console.log(`\nTOTAL : ${tot} éléments, ${none} sans effet, ${local} « enregistrés » seulement dans le navigateur, ${broken} en erreur`)
await browser.close()
