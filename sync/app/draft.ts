// The sets you ticked off, kept in the browser: phones throw pages away while you rest.
import { Effect, Option, Schema } from "effect"
import { Command } from "effect/ui"

export const Draft = Schema.Struct({
  /** Which session it belongs to. */
  session: Schema.String,
  ticked: Schema.Array(Schema.String),
  reps: Schema.Int
})
export type Draft = typeof Draft.Type

const KEY = "headrise-session"

export class SaveDraft extends Command.Service<SaveDraft>()("app/SaveDraft", {
  args: { draft: Draft },
  success: Schema.Void
}) {
  // Private windows may refuse. Then the ticks last as long as the page does.
  static readonly layer = this.toLayer(
    Effect.succeed(({ draft }) =>
      Effect.try({
        try: () => {
          localStorage.setItem(KEY, JSON.stringify(draft))
        },
        catch: () => "refused" as const
      }).pipe(Effect.ignore)
    )
  )
}

export const readDraft = (): Draft | null => {
  try {
    return Option.getOrNull(Schema.decodeUnknownOption(Schema.fromJsonString(Draft))(localStorage.getItem(KEY)))
  } catch {
    return null
  }
}
