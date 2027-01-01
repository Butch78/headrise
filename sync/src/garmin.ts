// Reads your own data from Garmin, with the personal key that you made in Garmin Connect.
import { Effect, Redacted, Schedule, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"

import type { HealthDay } from "./api.ts"

export const GARMIN = "https://personal.connectapi.garmin.com"

/** Never holds what Garmin answered, since that could end up in a log. */
export class GarminError extends Schema.TaggedError<GarminError, { readonly brand: unique symbol }>()("GarminError", {
  status: Schema.Int,
  path: Schema.String
}) {
  override get message() {
    const { status, path } = this
    const about =
      status === 0
        ? "There is no connection to Garmin"
        : status === 401 || status === 403
          ? "Garmin does not accept the key. It may have expired or been deleted"
          : status === 429
            ? "Garmin asks to slow down. Try again in an hour"
            : status === 200
              ? "Garmin answered in a way that this version does not know"
              : "Garmin could not answer"
    return `${about} (${status}, ${path}).`
  }
}

/** Garmin is often too busy to answer on the full hour. Tries again after 4, 12 and 28 minutes, but not
    when it refused the key or asked to slow down. */
export const patiently = <A, R>(reading: Effect.Effect<A, GarminError, R>) =>
  reading.pipe(
    Effect.retry({
      while: ({ status }) => status === 0 || status >= 500,
      times: 3,
      schedule: Schedule.exponential("4 minutes")
    })
  )

/** Trades the key for a token that works for a day, and returns a way to read with it. */
export const open = Effect.fnUntraced(function* (key: Redacted.Redacted, base: string = GARMIN) {
  const http = yield* HttpClient.HttpClient
  const send = (request: HttpClientRequest.HttpClientRequest, path: string) =>
    http.execute(request).pipe(
      Effect.flatMap((response): Effect.Effect<string, unknown> =>
        response.status >= 200 && response.status < 300
          ? response.text
          : Effect.fail(GarminError.make({ status: response.status, path }))
      ),
      Effect.timeout("30 seconds"),
      Effect.mapError((error) => (Schema.is(GarminError)(error) ? error : GarminError.make({ status: 0, path })))
    )
  const exchange = "/personalapitoken-service/personal-api/personal-api-key/token"
  const token = (yield* send(
    HttpClientRequest.post(base + exchange).pipe(
      HttpClientRequest.setHeader("authorization", `ApiKey ${Redacted.value(key)}`)
    ),
    "the key"
  )).trim()
  return Effect.fnUntraced(function* (path: string) {
    const text = yield* send(
      HttpClientRequest.get(base + path).pipe(
        HttpClientRequest.bearerToken(token),
        HttpClientRequest.setHeader("accept", "application/json")
      ),
      path.split("?")[0] ?? path
    )
    // A day without data can be an empty answer.
    return text.trim() === ""
      ? null
      : yield* Effect.try({
          try: () => JSON.parse(text) as unknown,
          catch: () => GarminError.make({ status: 200, path: path.split("?")[0] ?? path })
        })
  })
})

/** The date where you are, some days before another. */
export const dayBefore = (now: Date, ago: number) => {
  const then = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${then.getFullYear()}-${two(then.getMonth() + 1)}-${two(then.getDate())}`
}

// Anything can be missing: a watch that was off, or one that does not measure it.
const Maybe = Schema.optionalKey(Schema.NullOr(Schema.Finite))
const part = <F extends Schema.Struct.Fields>(fields: F) => Schema.optionalKey(Schema.NullOr(Schema.Struct(fields)))

const Days = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      calendarDate: Schema.String,
      movement: part({ steps: part({ value: Maybe, goal: Maybe }) }),
      heartRate: part({ restingValue: Maybe }),
      stress: part({ avgLevel: Maybe }),
      bodyBattery: part({ latestValue: Maybe, maxValue: Maybe }),
      intensityMinutes: part({ moderate: Maybe, vigorous: Maybe }),
      // Nothing measures it: it is what you tapped on the watch or in Garmin Connect.
      hydration: part({ consumedInFractionalMl: Maybe })
    })
  )
})

const Activities = Schema.Array(
  Schema.Struct({
    activityId: Schema.Finite,
    beginTimestamp: Schema.Finite,
    startTimeLocal: Schema.String,
    duration: Maybe,
    activityType: Schema.Struct({ typeKey: Schema.String })
  })
)

/** Below zero is how Garmin says that it does not know. */
const whole = (n: number | null | undefined) => (typeof n === "number" && n >= 0 ? Math.round(n) : null)

/** Shorter ones are mostly a button pressed by accident. */
const [WALK, WORKOUT] = [5 * 60, 10 * 60]

/** Turns Garmin's answers into days and workouts, leaving out names, places and everything else. */
export const understand = Effect.fnUntraced(
  function* (days: unknown, activities: unknown) {
    const { data } = yield* Schema.decodeUnknownEffect(Days)(days)
    const recorded = yield* Schema.decodeUnknownEffect(Activities)(activities ?? [])
    const long = (seconds: number, kind: RegExp) =>
      recorded.filter((a) => kind.test(a.activityType.typeKey) && (a.duration ?? 0) >= seconds)
    const walks = long(WALK, /walk|hiking/u)
    const known = new Map<string, HealthDay>()
    for (const { calendarDate: day, movement, heartRate, stress, bodyBattery, intensityMinutes, hydration } of data) {
      const steps = whole(movement?.steps?.value)
      // More than one source can know a day. The one with most steps was on your wrist.
      if ((known.get(day)?.steps ?? -1) > (steps ?? -1)) {
        continue
      }
      const [moderate, vigorous] = [whole(intensityMinutes?.moderate), whole(intensityMinutes?.vigorous)]
      known.set(day, {
        day,
        steps,
        goal: whole(movement?.steps?.goal),
        walks: walks.filter((a) => a.startTimeLocal.startsWith(day)).length,
        active: moderate === null && vigorous === null ? null : (moderate ?? 0) + 2 * (vigorous ?? 0),
        resting: whole(heartRate?.restingValue),
        stress: whole(stress?.avgLevel),
        battery: whole(bodyBattery?.latestValue),
        charged: whole(bodyBattery?.maxValue),
        water: whole(hydration?.consumedInFractionalMl)
      })
    }
    return {
      days: [...known.values()],
      workouts: long(WORKOUT, /strength/u).map((a) => ({ id: a.activityId, at: Math.round(a.beginTimestamp) }))
    }
  },
  Effect.catchTag("SchemaError", () => Effect.fail(GarminError.make({ status: 200, path: "days" })))
)

/** The last four weeks. */
export const recent = Effect.fnUntraced(function* (
  read: (path: string) => Effect.Effect<unknown, GarminError>,
  now: Date
) {
  const [from, to] = [dayBefore(now, 27), dayBefore(now, 0)]
  return yield* understand(
    yield* read(`/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`),
    yield* read(`/activitylist-service/activities/search/activities?start=0&limit=100&startDate=${from}&endDate=${to}`)
  )
})

/** The names and kinds of the fields in some data, without what is in them. */
export const outline = (data: unknown): ReadonlyArray<string> => {
  const found = new Map<string, Set<string>>()
  const visit = (value: unknown, path: string) => {
    if (Array.isArray(value)) {
      if (value.length === 0) {
        note(path, "empty list")
      }
      for (const item of value) {
        visit(item, `${path}[]`)
      }
    } else if (typeof value === "object" && value !== null) {
      if (Object.keys(value).length === 0) {
        note(path, "empty")
      }
      for (const [name, inner] of Object.entries(value)) {
        // Dates and ids can be names too, and those are yours.
        visit(inner, `${path}.${/^[A-Za-z_](?!.*\d{4})\w*$/u.test(name) ? name : "*"}`)
      }
    } else {
      note(path, kind(value))
    }
  }
  const note = (path: string, what: string) => {
    const kinds = found.get(path) ?? new Set()
    found.set(path, kinds.add(what))
  }
  visit(data, "")
  return [...found].map(([path, kinds]) => `${path || "(all)"}: ${[...kinds].join(" or ")}`)
}

const kind = (value: unknown) =>
  typeof value === "string"
    ? /^\d{4}-\d{2}-\d{2}$/u.test(value)
      ? "date"
      : /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/u.test(value)
        ? "date and time"
        : "text"
    : value === null
      ? "nothing"
      : typeof value
