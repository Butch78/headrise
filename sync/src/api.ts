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
import { LiftId, Maxes, Plan, WorkoutId } from "./nsuns.ts"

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

const At = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
/** Weights that a person can have on a bar. Anything else is a slip. */
const Kg = Schema.Number.check(Schema.isBetween({ minimum: 20, maximum: 500 }))
const Weights = Schema.Struct({ bench: Kg, squat: Kg, deadlift: Kg, press: Kg })
const Days = Schema.Int.check(Schema.isBetween({ minimum: 4, maximum: 5 }))
const Goal = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 7 }))
const Reps = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
const Short = Schema.String.check(Schema.isMaxLength(500))

/** Everything about the gym. Small enough to send whole, so nothing has to keep track of what went. */
export const GymRecords = Schema.Struct({
  gym: Schema.Array(Schema.Struct({
    id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/)),
    device: Schema.String.check(Schema.isMaxLength(100)),
    at: At,
    source: Schema.Literals(["plan", "own", "calendar"]),
    workout: Schema.NullOr(WorkoutId),
    reps: Schema.NullOr(Schema.Int),
    event: Schema.NullOr(Short)
  })),
  lifts: Schema.Array(Schema.Struct({ at: At, lift: LiftId, max: Schema.Finite })),
  settings: Schema.Array(Schema.Struct({
    name: Schema.Literals(["gym_days", "gym_goal"]),
    value: Schema.Int,
    at: At
  })),
  /** When the sessions were that you took back. */
  undone: Schema.Array(At)
})
export type GymRecords = typeof GymRecords.Type

/** A device sends its records, and gets back everybody's. */
const gym = HttpApiEndpoint.post("gym", "/gym", { payload: GymRecords, success: GymRecords })

/** Opens the app once, within `MINUTES`. */
export const Code = Schema.Struct({ code: Schema.String })
export const MINUTES = 10
const invite = HttpApiEndpoint.post("invite", "/codes", { success: Code })
const signOutAll = HttpApiEndpoint.post("signOutAll", "/sign-out-all", { success: Schema.Void })

export class HistoryGroup
  extends HttpApiGroup.make("history").add(send, days, gym, invite, signOutAll).middleware(Authorized)
{}

/** The browser sends it by itself, and scripts on the page cannot read it. */
export const cookie = HttpApiSecurity.apiKey({ key: "__Host-headrise", in: "cookie" })

export class SignedIn extends HttpApiMiddleware.Service<SignedIn>()("Headrise/SignedIn", {
  security: { cookie },
  error: HttpApiError.Unauthorized
}) {}

const signIn = HttpApiEndpoint.post("signIn", "/api/sign-in", {
  payload: Schema.Struct({ code: Schema.String.check(Schema.isMaxLength(40)) }),
  success: Schema.Void,
  error: HttpApiError.Forbidden
})

export class DoorGroup extends HttpApiGroup.make("door").add(signIn) {}

export const Session = Schema.Struct({
  at: At,
  source: Schema.Literals(["plan", "own", "calendar"]),
  workout: Schema.NullOr(WorkoutId),
  reps: Schema.NullOr(Schema.Int)
})
export type Session = typeof Session.Type

export const Gym = Schema.Struct({
  /** None before the programme has begun. */
  programme: Schema.NullOr(Schema.Struct({ next: Plan, maxes: Maxes })),
  goal: Schema.Int,
  /** The newest first, at least those of the last week. */
  sessions: Schema.Array(Session),
  /** The last session noted by hand. A new one says which it follows, so none is saved twice. */
  last: Schema.NullOr(At)
})
export type Gym = typeof Gym.Type

const last = Schema.NullOr(At)
export const Action = Schema.TaggedUnion({
  Done: { workout: WorkoutId, reps: Reps, last },
  Own: { last },
  Undo: { last: At },
  Start: { days: Days, once: Weights },
  SetMaxes: { maxes: Weights },
  SetGoal: { sessions: Goal }
})
export type Action = typeof Action.Type

/** What went up, if anything did. */
export const Raise = Schema.NullOr(Schema.Struct({ lift: LiftId, kg: Schema.Number }))

const read = HttpApiEndpoint.get("read", "/api/gym", { success: Gym })
/** A conflict means that another device was first. */
const act = HttpApiEndpoint.post("act", "/api/gym", { payload: Action, success: Raise, error: HttpApiError.Conflict })
const addDevice = HttpApiEndpoint.post("addDevice", "/api/codes", { success: Code })
const signOut = HttpApiEndpoint.post("signOut", "/api/sign-out", { success: Schema.Void })

export class AppGroup extends HttpApiGroup.make("app").add(read, act, addDevice, signOut).middleware(SignedIn) {}

/** What the app in the browser uses. */
export class BrowserApi extends HttpApi.make("HeadriseApp").add(DoorGroup, AppGroup) {}

export class HeadriseApi extends HttpApi.make("Headrise").add(HistoryGroup, DoorGroup, AppGroup) {}
