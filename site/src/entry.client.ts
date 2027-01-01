import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter, HtmlHydrate } from "effect/ui/html"

import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"

const container = document.querySelector("#app") ?? document.body
const state = document.querySelector("#state")

// Built pages carry their state. The dev server may serve the empty shell.
const Main = (
  state === null
    ? BrowserHost.mount(App, Router.props(AppRoute), container)
    : // What the build wrote into the page.
      // oxlint-disable-next-line typescript/no-unsafe-argument
      HtmlHydrate.hydrate(App, Router.props(AppRoute), container, JSON.parse(state.textContent))
).pipe(Layer.provide(BrowserRouter.layer({ routes: AppRoute })))

Layer.launch(Main).pipe(Effect.runFork)
