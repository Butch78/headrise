// The meals you swapped or skip today, kept in this browser.
import { Effect, Option, Schema } from "effect"
import { Command } from "effect/ui"

import { Swaps } from "./meals.ts"

const KEY = "headrise-meals"

export class SaveSwaps extends Command.Service<SaveSwaps>()("app/SaveSwaps", {
  args: { swaps: Swaps },
  success: Schema.Void
}) {
  // Private windows may refuse. Then they last as long as the page does.
  static readonly layer = this.toLayer(
    Effect.succeed(({ swaps }) =>
      Effect.try({
        try: () => {
          localStorage.setItem(KEY, JSON.stringify(swaps))
        },
        catch: () => "refused" as const
      }).pipe(Effect.ignore)
    )
  )
}

export const readSwaps = (): Swaps | null => {
  try {
    return Option.getOrNull(Schema.decodeUnknownOption(Schema.fromJsonString(Swaps))(localStorage.getItem(KEY)))
  } catch {
    return null
  }
}
