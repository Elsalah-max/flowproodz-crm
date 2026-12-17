import { createRouter as createTanStackRouter } from "@tanstack/react-router"
import { routeTree } from "./routeTree.gen"
import { LoadFailure } from "./components/load-failure"

export function getRouter() {
  const router = createTanStackRouter({
      routeTree,
      basepath: "/",
      scrollRestoration: true,
    defaultErrorComponent: LoadFailure,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  })

  return router
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
