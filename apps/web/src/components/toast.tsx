import { useSyncExternalStore } from "react"
import { CheckCircle2Icon, XCircleIcon } from "lucide-react"

type Toast = { id: number; kind: "ok" | "error"; text: string }

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

function push(kind: Toast["kind"], text: string) {
  const id = nextId++
  toasts = [...toasts, { id, kind, text }]
  emit()
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id)
    emit()
  }, 4000)
}

export const toast = {
  ok: (text: string) => push("ok", text),
  error: (text: string) => push("error", text),
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function Toaster() {
  const items = useSyncExternalStore(subscribe, () => toasts, () => toasts)
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col gap-2" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm shadow-lg"
        >
          {t.kind === "ok" ? (
            <CheckCircle2Icon className="size-4 text-emerald-600" />
          ) : (
            <XCircleIcon className="size-4 text-destructive" />
          )}
          {t.text}
        </div>
      ))}
    </div>
  )
}
