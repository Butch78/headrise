// The way from Claude to this app and back, when it asks whether it may read.
import { Effect, Option, Schema } from "effect"
import { Command } from "effect/ui"

import { Allow } from "../src/api.ts"

/** What Claude asks for in the address. Null if it is not Claude, or you came here yourself. */
export const readAsked = (search: string): Allow | null => {
  const asked = new URLSearchParams(search)
  return asked.get("response_type") === "code" && asked.get("code_challenge_method") === "S256"
    ? Option.getOrNull(
        Schema.decodeUnknownOption(Allow)({
          client: asked.get("client_id"),
          back: asked.get("redirect_uri"),
          challenge: asked.get("code_challenge"),
          state: asked.get("state") ?? "",
          add: (asked.get("scope") ?? "").split(" ").includes("write")
        })
      )
    : null
}

/** Leaves the app for another address. */
export class Leave extends Command.Service<Leave>()("app/Leave", {
  args: { to: Schema.String },
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ to }) =>
      Effect.sync(() => {
        location.assign(to)
      })
    )
  )
}
