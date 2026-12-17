/** Intégré au routeur pour rester disponible quand un module de page manque. */
export function LoadFailure() {
  const en = typeof document !== "undefined" && document.documentElement.lang.startsWith("en")
  return (
    <main role="alert" style={{ margin: "10vh auto", maxWidth: 520, padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <strong>Flowproodz</strong>
      <h1 style={{ fontSize: 24, margin: "16px 0" }}>{en ? "This page could not load" : "Impossible de charger cette page"}</h1>
      <p>{en ? "Wait a moment and reopen the page. Check the conversation before sending a message again." : "Patientez un instant puis rouvrez la page. Avant de renvoyer un message, vérifiez la conversation."}</p>
      <button type="button" onClick={() => window.location.reload()} style={{ background: "#17212b", color: "white", padding: "10px 16px", borderRadius: 10, marginTop: 20, cursor: "pointer" }}>
        {en ? "Reopen page" : "Rouvrir la page"}
      </button>
    </main>
  )
}
