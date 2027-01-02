import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"

import { App } from "./App.ts"
import { readDraft } from "./draft.ts"
import { listen } from "./feel.ts"
import { readAsked } from "./leave.ts"
import { readNow } from "./player.ts"
import { AppRoute } from "./routes.ts"

// The code is good only once, so it need not stay in the address or the history.
const initialCode = decodeURIComponent(location.hash.slice(1))
if (initialCode !== "") {
  history.replaceState(null, "", location.pathname + location.search)
}

listen()

BrowserHost.mount(
  App,
  Effect.map(Router.currentRoute(AppRoute), (route) => ({
    route,
    initialCode,
    address: location.host,
    asked: readAsked(location.search),
    initialDraft: readDraft()
  })),
  document.querySelector("#app") ?? document.body
).pipe(Layer.provide(BrowserRouter.layer({ routes: AppRoute })), Layer.launch, Effect.runFork)

// A page left open overnight still shows yesterday as today. While you listen it waits, since loading it stops the sound.
const opened = new Date().toDateString()
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && new Date().toDateString() !== opened && !readNow().playing) {
    location.reload()
  }
})
