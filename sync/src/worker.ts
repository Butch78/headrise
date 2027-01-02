import * as Cloudflare from "@alchemy.run/cloudflare"
import * as SQL from "@alchemy.run/cloudflare/D1/SQL"
import * as RemovalPolicy from "alchemy/RemovalPolicy"
import { Config, Effect, Layer, Path } from "effect"
import { Etag, FetchHttpClient, HttpPlatform, HttpRouter } from "effect/http"

import { NudgeStore } from "./nudges.ts"
import { post } from "./push.ts"
import * as Server from "./server.ts"
import { WatchStore } from "./watch.ts"

// A run on GitHub starts without the local record, and finds what is there by these names. On your own
// computer they are not set, and Alchemy keeps the names it made.
const named = (variable: string) => {
  const name = globalThis.process?.env?.[variable]
  return name === undefined || name === "" ? {} : { name }
}

// Your own address for the app, on a domain in the same Cloudflare account. The workers.dev address keeps working next
// to it. Without it, a deployment leaves the addresses that the Worker already has alone.
const domain = globalThis.process?.env?.["HEADRISE_DOMAIN"] ?? ""

// No deployment may delete or replace your history. Only "./setup.sh remove" lifts this.
export const Database = Cloudflare.D1.Database("History", {
  migrations: "./migrations",
  ...named("HEADRISE_DATABASE")
}).pipe(RemovalPolicy.protect(globalThis.process?.env?.["HEADRISE_REMOVE"] !== "yes"))

// Workers have no file system, and this API serves no files.
const NoFiles = Layer.succeed(HttpPlatform.HttpPlatform, {
  platform: "web",
  compression: {
    algorithms: new Set<HttpPlatform.CompressionAlgorithm>(),
    compressResponse: (response) => Effect.succeed(response)
  },
  fileResponse: () => Effect.die("no files here"),
  fileWebResponse: () => Effect.die("no files here")
})

export default Cloudflare.Worker(
  "Sync",
  {
    main: import.meta.url,
    ...named("HEADRISE_WORKER"),
    ...(domain === "" ? {} : { domain }),
    // The app in the browser. Only the shops' photos of their food come from elsewhere, and a
    // podcast, which reaches you over several addresses that the show can change. Everything else is an answer from the code below.
    assets: {
      directory: "./dist",
      notFoundHandling: "single-page-application",
      runWorkerFirst: [
        "/api/*",
        "/checks",
        "/days",
        "/gym",
        "/watch",
        "/codes",
        "/sign-out-all",
        "/mcp",
        "/oauth/*",
        "/from-phone/*",
        "/.well-known/*"
      ],
      headers: [
        "/*",
        "  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https://www.coop.ch https://sortiment.lidl.ch https://dm.emea.cms.aldi.cx; media-src https:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "  Referrer-Policy: no-referrer",
        "  X-Content-Type-Options: nosniff",
        "  X-Robots-Tag: noindex"
      ].join("\n")
    }
  },
  Effect.gen(function* () {
    // Read while deploying, and stored with the Worker as a secret.
    const token = yield* Config.Redacted("HEADRISE_TOKEN")
    // You add this one to the Worker in Cloudflare yourself. A deployment leaves it alone as long as it is not set here.
    const key = yield* Config.Redacted("HEADRISE_CLAUDE_KEY").pipe(Config.withDefault(null))
    // Your personal key from Garmin, stored like the token. Without it, the Worker reads nothing there.
    const garmin = yield* Config.Redacted("HEADRISE_GARMIN").pipe(Config.withDefault(null))
    const d1 = yield* Cloudflare.D1.QueryDatabase(Database)
    // Looks every quarter of an hour whether there is something to say. Cloudflare's clock is UTC, so the hours are worked out there.
    yield* Cloudflare.Workers.cron("*/15 * * * *", ({ scheduledTime }) =>
      NudgeStore.look(token, scheduledTime, post).pipe(
        Effect.tapCause((cause) => Effect.logError("No reminders this time", cause)),
        Effect.provide(SQL.D1Layer(d1))
      )
    )
    yield* Cloudflare.Workers.cron(WatchStore.WHEN, ({ scheduledTime }) =>
      WatchStore.look(garmin, scheduledTime).pipe(
        // Only the status and the address, never the key or what Garmin answered.
        Effect.tapCause((cause) => Effect.logError("Nothing from Garmin this time", cause)),
        Effect.provide([SQL.D1Layer(d1), FetchHttpClient.layer])
      )
    )
    return {
      fetch: yield* HttpRouter.toHttpEffect(
        Server.layer(token, { key }).pipe(
          Layer.provide(SQL.D1Layer(d1)),
          Layer.provide([Etag.layer, NoFiles, Path.layer])
        )
      )
    }
  }).pipe(Effect.provide([Cloudflare.D1.QueryDatabaseBinding, Cloudflare.Workers.CronEventSourceLive]))
)
