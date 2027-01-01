import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import { Effect } from "effect"

import Worker from "./src/worker.ts"

export default Alchemy.Stack(
  "Headrise",
  // The record of what was created stays in .alchemy/ on the machine that deploys.
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const worker = yield* Worker
    return { url: worker.url }
  })
)
