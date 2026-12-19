// Lancer : node --test src/lib/composio-allowlist.test.ts   (depuis apps/web)
import assert from "node:assert/strict"
import { test } from "node:test"
import { COMPOSIO_TOOLKIT_IDS, isAllowedComposioToolkit, resolveEnabledComposioToolkits } from "./composio-allowlist.ts"

test("Liste blanche stricte : seules les plateformes commerciales Flowproodz sont autorisées, les outils internes inutiles restent refusés", () => {
  for (const ok of ["gmail", "outlook", "googlecalendar", "googledocs", "googledrive", "googlesheets", "googlebusinessprofile", "googleanalytics", "googlesearchconsole", "googletagmanager", "googleads", "metaads", "facebook", "instagram", "linkedin"]) {
    assert.equal(isAllowedComposioToolkit(ok), true, ok)
  }
  for (const blocked of ["slack", "github", "discord", "jira", "notion", "trello", "stripe", "", "WHATSAPP"]) {
    assert.equal(isAllowedComposioToolkit(blocked), false, blocked)
  }
  assert.equal(COMPOSIO_TOOLKIT_IDS.length, 15)
})

test("Activation serveur : nécessite COMPOSIO_API_KEY + COMPOSIO_AUTH_CONFIG_<TOOLKIT>, et respecte le filtre COMPOSIO_ENABLED_TOOLKITS", () => {
  assert.deepEqual(resolveEnabledComposioToolkits({}), [])
  assert.deepEqual(resolveEnabledComposioToolkits({ COMPOSIO_API_KEY: "ck_test" }), [])

  const env = {
    COMPOSIO_API_KEY: "ck_test",
    COMPOSIO_AUTH_CONFIG_GMAIL: "ac_gmail_123",
    COMPOSIO_AUTH_CONFIG_GOOGLECALENDAR: "ac_gcal_456",
    COMPOSIO_AUTH_CONFIG_GOOGLEANALYTICS: "ac_ga_789",
    COMPOSIO_AUTH_CONFIG_SLACK: "ac_slack_ignored",
  }
  assert.deepEqual(
    resolveEnabledComposioToolkits(env).map((x) => x.id),
    ["gmail", "googlecalendar", "googleanalytics"],
  )

  // Restriction supplémentaire par COMPOSIO_ENABLED_TOOLKITS (ex. le fondateur n'ouvre que Gmail et Google Agenda)
  assert.deepEqual(
    resolveEnabledComposioToolkits({ ...env, COMPOSIO_ENABLED_TOOLKITS: "gmail, googlecalendar, slack" }).map((x) => x.id),
    ["gmail", "googlecalendar"],
  )
})
