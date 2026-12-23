import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import { Effect } from "effect"

const Website = Cloudflare.Website.EffectUI("Website", {
  compatibility: { date: "2026-11-01" }
})

export default Alchemy.Stack(
  "HeadriseSite",
  // The record of what was created stays in .alchemy/ on the machine that deploys.
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function*() {
    const site = yield* Website
    return { url: site.url }
  })
)
