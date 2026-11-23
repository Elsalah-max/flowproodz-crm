// Vérifie la migration 046 (associations durables) sur une base de TEST, avec des données fictives, dans une transaction annulée à la fin.
//
//   node --env-file=<fichier-d-environnement-de-TEST> scripts/verifier-association-test.mjs
//
// Sécurité : le script refuse de s'exécuter sans la table repère « _environnement_test » (créée à la main dans la base de test,
// jamais en production) et n'écrit rien de durable (ROLLBACK). Il n'affiche ni l'URL, ni le mot de passe : seulement le nom de la base et des PASS/FAIL.
import pg from "pg"

const url = process.env.DATABASE_URL
if (!url) {
  console.error("DATABASE_URL manquant (fichier d'environnement de TEST).")
  process.exit(1)
}
const client = new pg.Client({ connectionString: url })
await client.connect()

const results = []
const check = (name, ok, detail = "") => results.push({ name, ok, detail })
let aborted = false

try {
  const { rows: db } = await client.query("select current_database() as name")
  const { rows: marker } = await client.query("select to_regclass('public._environnement_test') as t")
  if (!marker[0].t) {
    console.error(`Arrêt : la base « ${db[0].name} » n'a pas la table repère _environnement_test. Ce n'est pas une base de test déclarée. Rien n'a été exécuté.`)
    aborted = true
  } else {
    console.log(`Base de test : ${db[0].name}`)
    await client.query("begin")

    // 1. Objets créés par la migration
    const cols = await client.query("select column_name from information_schema.columns where table_name = 'conversation' and column_name in ('sender_key_type','sender_key_value')")
    check("colonnes conversation.sender_key_type / sender_key_value", cols.rowCount === 2)
    const tbl = await client.query("select to_regclass('public.contact_alias') as t")
    check("table contact_alias", !!tbl.rows[0].t)
    const idx = await client.query("select indexdef from pg_indexes where indexname = 'contact_alias_active_uniq'")
    check("index unique partiel (association active)", idx.rowCount === 1 && /WHERE \(?revoked_at IS NULL/i.test(idx.rows[0].indexdef))

    // 2. Données fictives (annulées à la fin)
    await client.query("insert into organization (id, name, slug) values ('t-org1','Org test 1','t-org1'), ('t-org2','Org test 2','t-org2')")
    await client.query("insert into contact (id, organization_id, first_name) values ('t-a','t-org1','A'), ('t-b','t-org1','B'), ('t-x','t-org2','X')")
    const ins = (id, org, contact, channel, type, value) =>
      client.query("insert into contact_alias (id, organization_id, contact_id, channel, key_type, key_value) values ($1,$2,$3,$4,$5,$6)", [id, org, contact, channel, type, value])
    const expectFail = async (name, fn) => {
      await client.query("savepoint s")
      try {
        await fn()
        check(name, false, "aucune erreur alors qu'un refus était attendu")
        await client.query("rollback to savepoint s")
      } catch (e) {
        check(name, true, e.code ?? "")
        await client.query("rollback to savepoint s")
      }
    }

    await ins("t-al1", "t-org1", "t-a", "WhatsApp", "phone_e164", "+21698123456")
    check("association valide acceptée", true)
    await expectFail("2e association ACTIVE pour la même clé refusée", () => ins("t-al2", "t-org1", "t-b", "WhatsApp", "phone_e164", "+21698123456"))
    await ins("t-al3", "t-org2", "t-x", "WhatsApp", "phone_e164", "+21698123456")
    check("même clé dans un AUTRE espace acceptée (isolation par espace)", true)
    await expectFail("clé sur 8 chiffres refusée", () => ins("t-al4", "t-org1", "t-a", "WhatsApp", "phone_e164", "98123456"))
    await expectFail("numéro sans « + » refusé", () => ins("t-al5", "t-org1", "t-a", "WhatsApp", "phone_e164", "21698123456"))
    await expectFail("e-mail avec majuscules refusé", () => ins("t-al6", "t-org1", "t-a", "E-mail", "email", "Contact@Societe.tn"))
    await expectFail("type de clé incohérent avec le canal refusé", () => ins("t-al7", "t-org1", "t-a", "E-mail", "phone_e164", "+21698123456"))
    await expectFail("type de clé inconnu refusé", () => ins("t-al8", "t-org1", "t-a", "WhatsApp", "phone8", "98123456"))

    // 3. Révocation puis nouvelle association pour la même clé
    await client.query("update contact_alias set revoked_at = now() where id = 't-al1'")
    await ins("t-al9", "t-org1", "t-b", "WhatsApp", "phone_e164", "+21698123456")
    check("après révocation, la même clé peut être associée de nouveau (historique conservé)", true)
    const hist = await client.query("select count(*)::int as n from contact_alias where organization_id = 't-org1' and key_value = '+21698123456'")
    check("l'association révoquée reste en base (audit)", hist.rows[0].n === 2)

    // 4. Suppression de la fiche : l'association disparaît avec elle
    await client.query("delete from contact where id = 't-b'")
    const left = await client.query("select count(*)::int as n from contact_alias where contact_id = 't-b'")
    check("suppression de la fiche : association supprimée (cascade)", left.rows[0].n === 0)
  }
} catch (e) {
  check("exécution sans erreur inattendue", false, String(e.message ?? e))
} finally {
  if (!aborted) await client.query("rollback").catch(() => {})
  await client.end()
}

if (!aborted) {
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `  [${r.detail}]` : ""}`)
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed}/${results.length} contrôles réussis. Transaction annulée : aucune donnée conservée.`)
  process.exit(failed ? 1 : 0)
}
process.exit(aborted ? 2 : 0)
