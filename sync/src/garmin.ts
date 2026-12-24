// Reads your own data from Garmin, with the personal key that you made in Garmin Connect.
import { Data, Effect, Redacted } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"

export const GARMIN = "https://personal.connectapi.garmin.com"

/** Never holds what Garmin answered, since that could end up in a log. */
export class GarminError extends Data.TaggedError("GarminError")<{ readonly status: number; readonly path: string }> {
  override get message() {
    const { status, path } = this
    const about = status === 0
      ? "There is no connection to Garmin"
      : status === 401 || status === 403
      ? "Garmin does not accept the key. It may have expired or been deleted"
      : status === 429
      ? "Garmin asks to slow down. Try again in an hour"
      : "Garmin could not answer"
    return `${about} (${status}, ${path}).`
  }
}

/** Trades the key for a token that works for a day, and returns a way to read with it. */
export const open = Effect.fnUntraced(function*(key: Redacted.Redacted, base: string = GARMIN) {
  const http = yield* HttpClient.HttpClient
  const send = (request: HttpClientRequest.HttpClientRequest, path: string) =>
    http.execute(request).pipe(
      Effect.flatMap((response): Effect.Effect<string, unknown> =>
        response.status >= 200 && response.status < 300
          ? response.text
          : Effect.fail(new GarminError({ status: response.status, path }))
      ),
      Effect.timeout("30 seconds"),
      Effect.catch((error) =>
        Effect.fail(error instanceof GarminError ? error : new GarminError({ status: 0, path }))
      )
    )
  const exchange = "/personalapitoken-service/personal-api/personal-api-key/token"
  const token = (yield* send(
    HttpClientRequest.post(base + exchange).pipe(
      HttpClientRequest.setHeader("authorization", `ApiKey ${Redacted.value(key)}`)
    ),
    "the key"
  )).trim()
  return Effect.fnUntraced(function*(path: string) {
    const text = yield* send(
      HttpClientRequest.get(base + path).pipe(
        HttpClientRequest.bearerToken(token),
        HttpClientRequest.setHeader("accept", "application/json")
      ),
      path.split("?")[0]!
    )
    // A day without data can be an empty answer.
    return text.trim() === "" ? null : yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: () => new GarminError({ status: 200, path: path.split("?")[0]! })
    })
  })
})

/** The names and kinds of the fields in some data, without what is in them. */
export const outline = (data: unknown): ReadonlyArray<string> => {
  const found = new Map<string, Set<string>>()
  const visit = (value: unknown, path: string) => {
    if (Array.isArray(value)) {
      if (value.length === 0) note(path, "empty list")
      for (const item of value) visit(item, `${path}[]`)
    } else if (typeof value === "object" && value !== null) {
      if (Object.keys(value).length === 0) note(path, "empty")
      for (const [name, inner] of Object.entries(value)) {
        // Dates and ids can be names too, and those are yours.
        visit(inner, `${path}.${/^[A-Za-z_](?!.*\d{4})\w*$/.test(name) ? name : "*"}`)
      }
    } else note(path, kind(value))
  }
  const note = (path: string, what: string) => {
    const kinds = found.get(path) ?? new Set()
    found.set(path, kinds.add(what))
  }
  visit(data, "")
  return [...found].map(([path, kinds]) => `${path || "(all)"}: ${[...kinds].join(" or ")}`)
}

const kind = (value: unknown) =>
  typeof value !== "string"
    ? value === null ? "nothing" : typeof value
    : /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? "date"
    : /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)
    ? "date and time"
    : "text"
