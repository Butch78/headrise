import { Effect, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { App } from "./App.ts"
import { readDraft } from "./draft.ts"

// The code is good only once, so it need not stay in the address or the history.
const initialCode = decodeURIComponent(location.hash.slice(1))
if (initialCode !== "") history.replaceState(null, "", location.pathname)

BrowserHost.mount(
  App,
  { initialCode, address: location.host, initialDraft: readDraft() },
  document.getElementById("app")!
).pipe(Layer.launch, Effect.runFork)
