/// <reference types="effect/ui/html/HtmlServerViteDocument" />
import { layerHttp } from "effect/ui/html/HtmlServerHttp"
import { document } from "virtual:effect/ui/document"

import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"

export default layerHttp(App, { routes: AppRoute, document })

export const prerender = ["/", "/404"]
