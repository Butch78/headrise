// What devices and the Worker say to each other. Shared by both sides.
import { Schema } from "effect"
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSecurity
} from "effect/http-api"

/** One look through the camera. The measurements stay on the device: they only fit its camera. */
export const Check = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/)),
  device: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  at: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  state: Schema.Literals(["good", "checking", "slipped", "away", "no-camera"]),
  why: Schema.String.check(Schema.isMaxLength(300))
})
export interface Check extends Schema.Schema.Type<typeof Check> {}

export const BATCH = 200

/** How one device's day went. `seen` counts the looks that found you. */
export const Day = Schema.Struct({
  day: Schema.String,
  device: Schema.String,
  seen: Schema.Int,
  good: Schema.Int
})
export interface Day extends Schema.Schema.Type<typeof Day> {}

export class Authorized extends HttpApiMiddleware.Service<Authorized>()("Headrise/Authorized", {
  security: { token: HttpApiSecurity.bearer },
  error: HttpApiError.Unauthorized,
  requiredForClient: true
}) {}

const send = HttpApiEndpoint.post("send", "/checks", {
  payload: Schema.Struct({ checks: Schema.Array(Check).check(Schema.isMaxLength(BATCH)) }),
  success: Schema.Struct({ received: Schema.Int })
})

/** `offset` is the caller's time zone in minutes east of UTC, so days start at their midnight. */
const days = HttpApiEndpoint.get("days", "/days", {
  query: {
    since: Schema.NumberFromString.check(Schema.isInt()),
    offset: Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween({ minimum: -840, maximum: 840 }))
  },
  success: Schema.Array(Day)
})

export class HistoryGroup extends HttpApiGroup.make("history").add(send).add(days).middleware(Authorized) {}

export class HeadriseApi extends HttpApi.make("Headrise").add(HistoryGroup) {}
