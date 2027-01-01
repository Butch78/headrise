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
  id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/u)),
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
const Kg = Schema.Finite.check(Schema.isBetween({ minimum: 20, maximum: 500 }))
const Weights = Schema.Struct({ bench: Kg, squat: Kg, deadlift: Kg, press: Kg })
const Days = Schema.Int.check(Schema.isBetween({ minimum: 4, maximum: 5 }))
const Goal = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 7 }))
const Reps = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
const Short = Schema.String.check(Schema.isMaxLength(500))

/** Everything about the gym. Small enough to send whole, so nothing has to keep track of what went. */
export const GymRecords = Schema.Struct({
  gym: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/u)),
      device: Schema.String.check(Schema.isMaxLength(100)),
      at: At,
      source: Schema.Literals(["plan", "own", "calendar"]),
      workout: Schema.NullOr(WorkoutId),
      reps: Schema.NullOr(Schema.Int),
      event: Schema.NullOr(Short)
    })
  ),
  lifts: Schema.Array(Schema.Struct({ at: At, lift: LiftId, max: Schema.Finite })),
  settings: Schema.Array(
    Schema.Struct({
      name: Schema.Literals(["gym_days", "gym_goal"]),
      value: Schema.Int,
      at: At
    })
  ),
  /** When the sessions were that you took back. */
  undone: Schema.Array(At)
})
export type GymRecords = typeof GymRecords.Type

/** The date where you are, such as 2026-12-24. */
export const DayName = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))

/** How a day of eating went. All that devices learn: what you ate stays in the database. */
export const FoodDay = Schema.Struct({ day: DayName, protein: Schema.Finite, goal: Schema.NullOr(Schema.Int) })
export type FoodDay = typeof FoodDay.Type

/** What a device needs to know about German. */
export const GermanNews = Schema.Struct({
  days: Schema.Array(Schema.Struct({ day: DayName, done: Schema.Int, homework: Schema.Int })),
  homework: Schema.Array(Schema.Struct({ what: Schema.String, due: DayName })),
  /** When to prompt you, if at all. */
  hour: Schema.NullOr(Schema.Int)
})
export type GermanNews = typeof GermanNews.Type

/** How a night of reading went. All that devices learn: which book it was stays in the database. */
export const ReadingDay = Schema.Struct({ day: DayName, pages: Schema.Int, finished: Schema.Int })
export type ReadingDay = typeof ReadingDay.Type

const Count = Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 200_000 })))

/** How a day went, by your watch. Nothing about where you were. */
export const HealthDay = Schema.Struct({
  day: DayName,
  steps: Count,
  /** Steps to aim for. */
  goal: Count,
  walks: Schema.Int,
  /** Minutes, where hard ones count twice. */
  active: Count,
  /** Resting heart rate. */
  resting: Count,
  stress: Count,
  battery: Count,
  /** The most that the battery had that day. */
  charged: Count,
  /** Ml that you noted on the watch or in Garmin Connect. Missing if Garmin did not say. */
  water: Schema.optionalKey(Count)
})
export type HealthDay = typeof HealthDay.Type

/** A device sends its records, and gets back everybody's. */
const gym = HttpApiEndpoint.post("gym", "/gym", {
  payload: GymRecords,
  // Optional, because devices and the Worker are not brought up to date at the same moment.
  success: Schema.Struct({
    ...GymRecords.fields,
    food: Schema.optionalKey(Schema.Array(FoodDay)),
    learning: Schema.optionalKey(GermanNews),
    reading: Schema.optionalKey(Schema.Array(ReadingDay)),
    /** The days from your watch, once the Worker reads them itself, and when it last did. */
    watch: Schema.optionalKey(Schema.Struct({ at: At, days: Schema.Array(HealthDay) }))
  })
})

const watch = HttpApiEndpoint.post("watch", "/watch", {
  payload: Schema.Struct({ days: Schema.Array(HealthDay).check(Schema.isMaxLength(60)) }),
  success: Schema.Void
})

/** Opens the app once, within `MINUTES`. */
export const Code = Schema.Struct({ code: Schema.String })
export const MINUTES = 10
const invite = HttpApiEndpoint.post("invite", "/codes", { success: Code })
const signOutAll = HttpApiEndpoint.post("signOutAll", "/sign-out-all", { success: Schema.Void })

export class HistoryGroup extends HttpApiGroup.make("history")
  .add(send, days, gym, watch, invite, signOutAll)
  .middleware(Authorized) {}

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
  source: Schema.Literals(["plan", "own", "calendar", "watch"]),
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
  last: Schema.NullOr(At),
  /** When the phone noticed that you were at the gym, the newest first. */
  visits: Schema.Array(Schema.Struct({ arrived: At, left: At }))
})
export type Gym = typeof Gym.Type

const last = Schema.NullOr(At)
export const Action = Schema.TaggedUnion({
  Done: { workout: WorkoutId, reps: Reps, last },
  Own: { last },
  /** A session you forgot to note, on a day that is over. */
  OwnBefore: { at: At },
  TakeBack: { at: At },
  Undo: { last: At },
  Start: { days: Days, once: Weights },
  SetMaxes: { maxes: Weights },
  /** Switches between the lighter version for a cut and the four full days. The weights stay. */
  SetCut: { cut: Schema.Boolean },
  SetGoal: { sessions: Goal }
})
export type Action = typeof Action.Type

/** What went up, if anything did. */
export const Raise = Schema.NullOr(Schema.Struct({ lift: LiftId, kg: Schema.Finite }))

const read = HttpApiEndpoint.get("read", "/api/gym", { success: Gym })
/** A conflict means that another device was first. */
const act = HttpApiEndpoint.post("act", "/api/gym", { payload: Action, success: Raise, error: HttpApiError.Conflict })
const addDevice = HttpApiEndpoint.post("addDevice", "/api/codes", { success: Code })
const signOut = HttpApiEndpoint.post("signOut", "/api/sign-out", { success: Schema.Void })

export const FOOD_LIMITS = { protein: 300, kcal: 5000, goal: [30, 300], kg: [30, 350] } as const
const Name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80))
const Protein = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: FOOD_LIMITS.protein }))
const Kcal = Schema.NullOr(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: FOOD_LIMITS.kcal })))

/** Something to eat, with what one portion of it has. */
export const Portion = Schema.Struct({ name: Name, protein: Protein, kcal: Kcal })
export type Portion = typeof Portion.Type

/** There if Claude added it from outside. */
const claude = Schema.optionalKey(Schema.Literal(true))

export const Food = Schema.Struct({
  eaten: Schema.Array(Schema.Struct({ id: Schema.String, ...Portion.fields, claude })),
  /** Grams of protein to aim for on this day. */
  goal: Schema.NullOr(Schema.Int),
  /** What you eat most, to note again with one tap. */
  usual: Schema.Array(Portion),
  /** The newest first. */
  weights: Schema.Array(Schema.Struct({ day: DayName, kg: Schema.Finite, claude }))
})
export type Food = typeof Food.Type

export const FoodAction = Schema.TaggedUnion({
  /** The browser picks the id, so sending it twice notes it once. */
  Eat: { id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/u)), day: DayName, portion: Portion },
  Remove: { id: Schema.String.check(Schema.isMaxLength(40)) },
  SetGoal: {
    day: DayName,
    grams: Schema.Int.check(Schema.isBetween({ minimum: FOOD_LIMITS.goal[0], maximum: FOOD_LIMITS.goal[1] }))
  },
  Weigh: {
    day: DayName,
    kg: Schema.Finite.check(Schema.isBetween({ minimum: FOOD_LIMITS.kg[0], maximum: FOOD_LIMITS.kg[1] }))
  }
})
export type FoodAction = typeof FoodAction.Type

const readFood = HttpApiEndpoint.get("readFood", "/api/food", { query: { day: DayName }, success: Food })
const eat = HttpApiEndpoint.post("eat", "/api/food", { payload: FoodAction, success: Schema.Void })

/** The last four weeks that the watch knows about, the newest first. */
const readHealth = HttpApiEndpoint.get("readHealth", "/api/health", { success: Schema.Array(HealthDay) })

const Id = Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/u))
const Text = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

export const Water = Schema.Struct({
  drinks: Schema.Array(Schema.Struct({ id: Schema.String, ml: Schema.Int })),
  /** What you drank of what is noted as food, such as a coffee. */
  food: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, ml: Schema.Int })),
  /** What the watch counted for the whole day, in ml. It cannot say which drinks those were. */
  watch: Schema.NullOr(Schema.Int)
})
export type Water = typeof Water.Type

export const WATER_LIMITS = [10, 3000] as const
/** The browser picks the id, so sending it twice notes it once. */
const NewDrink = {
  id: Id,
  day: DayName,
  ml: Schema.Int.check(Schema.isBetween({ minimum: WATER_LIMITS[0], maximum: WATER_LIMITS[1] }))
}
export const WaterAction = Schema.TaggedUnion({
  Drink: NewDrink,
  Remove: { id: Id }
})
export type WaterAction = typeof WaterAction.Type

const readWater = HttpApiEndpoint.get("readWater", "/api/water", { query: { day: DayName }, success: Water })
const drink = HttpApiEndpoint.post("drink", "/api/water", { payload: WaterAction, success: Schema.Void })

export const SLEEP_LIMITS = [30, 960] as const
/** The night that ended on this day. */
export const Sleep = Schema.Struct({
  minutes: Schema.NullOr(Schema.Int),
  claude,
  /** The seven nights up to it, those that were noted. Null if none was. */
  week: Schema.NullOr(Schema.Struct({ nights: Schema.Int, average: Schema.Int }))
})
export type Sleep = typeof Sleep.Type
const readSleep = HttpApiEndpoint.get("readSleep", "/api/sleep", { query: { day: DayName }, success: Sleep })
const noteSleep = HttpApiEndpoint.post("noteSleep", "/api/sleep", {
  payload: Schema.Struct({
    day: DayName,
    minutes: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: SLEEP_LIMITS[0], maximum: SLEEP_LIMITS[1] })))
  }),
  success: Schema.Void
})

/** The short routine after getting up. */
export const Morning = Schema.Struct({ done: Schema.Boolean })
const readMorning = HttpApiEndpoint.get("readMorning", "/api/morning", { query: { day: DayName }, success: Morning })
const markMorning = HttpApiEndpoint.post("markMorning", "/api/morning", {
  payload: Schema.Struct({ day: DayName, done: Schema.Boolean }),
  success: Schema.Void
})

export const HOURS = [8, 21] as const

export const German = Schema.Struct({
  /** Whether you did some on this day. */
  done: Schema.Boolean,
  homework: Schema.Array(Schema.Struct({ id: Schema.String, what: Schema.String, due: DayName, done: Schema.Boolean })),
  /** When to prompt you on the desktop, if at all. */
  hour: Schema.NullOr(Schema.Int)
})
export type German = typeof German.Type

export const GermanAction = Schema.TaggedUnion({
  MarkDay: { day: DayName, done: Schema.Boolean },
  AddHomework: { id: Id, what: Text, due: DayName },
  MarkHomework: { id: Id, done: Schema.Boolean, day: DayName },
  RemoveHomework: { id: Id },
  SetHour: { hour: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: HOURS[0], maximum: HOURS[1] }))) }
})
export type GermanAction = typeof GermanAction.Type

const readGerman = HttpApiEndpoint.get("readGerman", "/api/german", { query: { day: DayName }, success: German })
const learn = HttpApiEndpoint.post("learn", "/api/german", { payload: GermanAction, success: Schema.Void })

export const BOOK_LIMITS = { pages: 5000, night: 1000 } as const
const Pages = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: BOOK_LIMITS.pages }))

export const Book = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  pages: Schema.Int,
  /** Pages read so far, those from before you noted any included. */
  read: Schema.Int,
  started: DayName
})
export type Book = typeof Book.Type

export const Reading = Schema.Struct({
  current: Schema.NullOr(Book),
  /** What you read on the night that began on this day. */
  noted: Schema.Array(Schema.Struct({ book: Schema.String, title: Schema.String, pages: Schema.Int, claude })),
  /** The newest first. */
  finished: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, day: DayName }))
})
export type Reading = typeof Reading.Type

export const ReadingAction = Schema.TaggedUnion({
  Start: {
    id: Id,
    title: Text,
    pages: Pages,
    before: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: BOOK_LIMITS.pages })),
    day: DayName
  },
  Change: { book: Id, title: Text, pages: Pages },
  /** The pages of one night. None takes it back. */
  Note: {
    day: DayName,
    book: Id,
    pages: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: BOOK_LIMITS.night }))
  },
  End: { book: Id, day: DayName, finished: Schema.Boolean },
  Reopen: { book: Id }
})
export type ReadingAction = typeof ReadingAction.Type

const readReading = HttpApiEndpoint.get("readReading", "/api/reading", { query: { day: DayName }, success: Reading })
const noteReading = HttpApiEndpoint.post("noteReading", "/api/reading", {
  payload: ReadingAction,
  success: Schema.Void
})

/** A person's id, also in the address of their page. */
export const PersonId = Id
const Note = Schema.String.check(Schema.isMaxLength(2000))
/** What you know of a person. */
const about = {
  name: Name,
  about: Note,
  /** Month and day, such as 04-23. Many people never tell you the year. */
  birthday: Schema.NullOr(Schema.String.check(Schema.isPattern(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/u))),
  born: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1900, maximum: 2100 }))),
  /** Days until it is time to be in touch again. Null for no reminder. */
  every: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3650 })))
}
export const PersonDetails = Schema.Struct(about)
export type PersonDetails = typeof PersonDetails.Type
export const Person = Schema.Struct({ id: Schema.String, ...about, since: DayName, last: Schema.NullOr(DayName) })
export type Person = typeof Person.Type
export const PersonNotes = Schema.Struct({
  person: Person,
  /** The newest first. */
  contacts: Schema.Array(Schema.Struct({ id: Schema.String, day: DayName, note: Schema.String }))
})
export type PersonNotes = typeof PersonNotes.Type

export const PeopleAction = Schema.TaggedUnion({
  /** `last` is when you were in touch before you added them, if you know. */
  Add: { id: Id, day: DayName, last: Schema.NullOr(DayName), ...about },
  Change: { id: Id, ...about },
  /** With all that you noted. */
  Remove: { id: Id },
  Contact: { id: Id, person: Id, day: DayName, note: Note },
  RemoveContact: { id: Id }
})
export type PeopleAction = typeof PeopleAction.Type

const readPeople = HttpApiEndpoint.get("readPeople", "/api/people", { success: Schema.Array(Person) })
/** Null if you removed them. */
const readPerson = HttpApiEndpoint.get("readPerson", "/api/person", {
  query: { id: Id },
  success: Schema.NullOr(PersonNotes)
})
const notePeople = HttpApiEndpoint.post("notePeople", "/api/people", { payload: PeopleAction, success: Schema.Void })

/** Dollars that the assistant may cost in a month. Past it, the chat stops until the next one. */
export const CHAT_LIMIT = 5

export const Chat = Schema.Struct({
  /** Whether the Worker has a key for the model. */
  on: Schema.Boolean,
  /** The oldest first. */
  messages: Schema.Array(
    Schema.Struct({ id: Schema.String, who: Schema.Literals(["you", "claude"]), words: Schema.String })
  ),
  /** What it noted about you. */
  remembered: Schema.Array(Schema.Struct({ id: Schema.String, fact: Schema.String })),
  /** Dollars this month, with what is set aside for an answer that is still coming. */
  spent: Schema.Finite
})
export type Chat = typeof Chat.Type

export const Question = Schema.Struct({
  id: Id,
  words: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  day: DayName,
  time: Schema.String.check(Schema.isPattern(/^\d{2}:\d{2}$/u)),
  /** Your time zone in minutes east of UTC. */
  offset: Schema.Int.check(Schema.isBetween({ minimum: -840, maximum: 840 }))
})
export type Question = typeof Question.Type
export const Asked = Schema.Struct({ said: Schema.Literals(["answered", "off", "limit", "key", "trouble"]) })
export type Asked = typeof Asked.Type

export const ChatAction = Schema.TaggedUnion({
  /** Removes one note about you. */
  Forget: { id: Id },
  /** Removes the conversation. The notes stay. */
  Clear: {}
})
export type ChatAction = typeof ChatAction.Type

const readChat = HttpApiEndpoint.get("readChat", "/api/chat", { success: Chat })
const ask = HttpApiEndpoint.post("ask", "/api/ask", { payload: Question, success: Asked })
const tidyChat = HttpApiEndpoint.post("tidyChat", "/api/chat", { payload: ChatAction, success: Schema.Void })

/** What a notification can be about. Each has its own switch. */
export const NUDGES = ["reading", "weight", "food", "german", "people"] as const
export const Nudge = Schema.Literals(NUDGES)
export type Nudge = typeof Nudge.Type
/** Minutes after midnight. */
const Minute = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1439 }))
/** Nothing is sent from one until the other. The same twice means never quiet. */
export const Quiet = Schema.Struct({ from: Minute, to: Minute })
export type Quiet = typeof Quiet.Type

export const Nudges = Schema.Struct({
  /** Whether this browser is one that gets them. */
  here: Schema.Boolean,
  /** The public half of the key that signs them. A browser wants it before it takes any. */
  key: Schema.String,
  on: Schema.Array(Nudge),
  quiet: Quiet
})
export type Nudges = typeof Nudges.Type

/** The push services of Chrome, Firefox, Safari and Edge. The Worker sends to no other address. */
const SERVICES =
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//u
export const Device = Schema.Struct({
  endpoint: Schema.String.check(Schema.isMaxLength(1000), Schema.isPattern(SERVICES)),
  // 65 and 16 bytes, in the letters that addresses can have.
  p256dh: Schema.String.check(Schema.isPattern(/^[\w-]{87}$/u)),
  auth: Schema.String.check(Schema.isPattern(/^[\w-]{22}$/u))
})
export type Device = typeof Device.Type

export const NudgeAction = Schema.TaggedUnion({
  /** For the browser that asks. */
  TurnOn: { device: Device },
  TurnOff: {},
  /** For all of them. */
  Choose: { nudge: Nudge, on: Schema.Boolean },
  KeepQuiet: { quiet: Quiet }
})
export type NudgeAction = typeof NudgeAction.Type
/** "gone" is when the browser no longer takes any. */
export const Tried = Schema.Struct({ said: Schema.Literals(["sent", "gone", "trouble"]) })
export type Tried = typeof Tried.Type

const readNudges = HttpApiEndpoint.get("readNudges", "/api/nudges", { success: Nudges })
const setNudges = HttpApiEndpoint.post("setNudges", "/api/nudges", { payload: NudgeAction, success: Schema.Void })
const tryNudge = HttpApiEndpoint.post("tryNudge", "/api/nudges/try", { success: Tried })

/** Your conversation or project in Claude, which the chat icon opens. Null for the chat of this app. */
export const ClaudeAddress = Schema.String.check(
  Schema.isPattern(/^https:\/\/claude\.ai\/[\w\-./?=&%#~]+$/u),
  Schema.isMaxLength(300)
)
export const ChatLink = Schema.Struct({ address: Schema.NullOr(ClaudeAddress) })
export type ChatLink = typeof ChatLink.Type
const readChatLink = HttpApiEndpoint.get("readChatLink", "/api/chat-link", { success: ChatLink })
const keepChatLink = HttpApiEndpoint.post("keepChatLink", "/api/chat-link", { payload: ChatLink, success: Schema.Void })

/** The only one that may ask to read from outside, and the only address that its code is sent to. */
export const CLAUDE = { id: "claude", back: "https://claude.ai/api/mcp/auth_callback" } as const

/** What Claude puts in the address of the page that asks you. */
export const Allow = Schema.Struct({
  client: Schema.Literal(CLAUDE.id),
  back: Schema.Literal(CLAUDE.back),
  /** A SHA-256 digest. Only Claude knows what it was made from. */
  challenge: Schema.String.check(Schema.isPattern(/^[\w-]{43}$/u)),
  state: Schema.String.check(Schema.isMaxLength(4000)),
  /** Whether it may add entries too. */
  add: Schema.Boolean
})
export type Allow = typeof Allow.Type

/** Something that Claude added, in words. */
export const Added = Schema.Struct({ id: Schema.String, day: DayName, what: Schema.String })
export type Added = typeof Added.Type

const readClaude = HttpApiEndpoint.get("readClaude", "/api/claude", {
  success: Schema.Struct({
    connected: Schema.Boolean,
    /** Whether it may add entries too. */
    adds: Schema.Boolean,
    /** The newest first. */
    added: Schema.Array(Added)
  })
})
/** Takes back something that Claude added. */
const undoClaude = HttpApiEndpoint.post("undoClaude", "/api/claude/undo", {
  payload: Schema.Struct({ id: Id }),
  success: Schema.Void
})
const allowClaude = HttpApiEndpoint.post("allowClaude", "/api/claude/allow", {
  payload: Allow,
  success: Schema.Struct({ to: Schema.String })
})
const stopClaude = HttpApiEndpoint.post("stopClaude", "/api/claude/stop", { success: Schema.Void })

/** SHA-256 of what only the Android app knows, in hex. */
export const PhoneChallenge = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u))
const Hex = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u))
const DayMinutes = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1500 }))

/** A day on the phone. Null is what the app was not allowed to look at. Of the apps only names and minutes. */
export const PhoneDay = Schema.Struct({
  day: DayName,
  screen: Schema.NullOr(DayMinutes),
  steps: Count,
  sleep: Schema.NullOr(DayMinutes),
  apps: Schema.Array(Schema.Struct({ app: Name, minutes: DayMinutes })).check(Schema.isMaxLength(200))
})
export type PhoneDay = typeof PhoneDay.Type

/** From when to when you were at a gym. Not which one, or where. */
export const Visit = Schema.Struct({ id: Id, arrived: At, left: At }).check(
  Schema.makeFilter(({ arrived, left }) => left > arrived && left - arrived <= 86_400_000)
)
export type Visit = typeof Visit.Type

export const Screen = Schema.Struct({
  /** Whether a phone may send. */
  connected: Schema.Boolean,
  /** The last seven that are known, the newest first. */
  days: Schema.Array(Schema.Struct({ day: DayName, minutes: Schema.Int })),
  /** Of the day that was asked for, the longest first. */
  apps: Schema.Array(Schema.Struct({ app: Schema.String, minutes: Schema.Int }))
})
export type Screen = typeof Screen.Type

const readScreen = HttpApiEndpoint.get("readScreen", "/api/screen", { query: { day: DayName }, success: Screen })
const allowPhone = HttpApiEndpoint.post("allowPhone", "/api/phone/allow", {
  payload: Schema.Struct({ challenge: PhoneChallenge }),
  success: Code
})
const stopPhone = HttpApiEndpoint.post("stopPhone", "/api/phone/stop", { success: Schema.Void })

export class PhoneKey extends HttpApiMiddleware.Service<PhoneKey>()("Headrise/PhoneKey", {
  security: { key: HttpApiSecurity.bearer },
  error: HttpApiError.Unauthorized
}) {}

const Widget = Schema.Struct({
  protein: Schema.Int,
  proteinGoal: Schema.Int,
  kcal: Schema.Int,
  kcalGoal: Schema.Int,
  water: Schema.Int,
  waterGoal: Schema.Int
})

/** The page that lets the phone in is at /phone, so these are elsewhere. */
export class PairingGroup extends HttpApiGroup.make("pairing").add(
  HttpApiEndpoint.post("pair", "/from-phone/pair", {
    payload: Schema.Struct({ code: Hex, verifier: Hex }),
    success: Schema.Struct({ key: Schema.String }),
    error: HttpApiError.Forbidden
  })
) {}

export class PhoneGroup extends HttpApiGroup.make("phone")
  .add(
    HttpApiEndpoint.post("sendDays", "/from-phone/days", {
      payload: Schema.Struct({ days: Schema.Array(PhoneDay).check(Schema.isMaxLength(10)) }),
      success: Schema.Void
    }),
    HttpApiEndpoint.post("sendVisit", "/from-phone/visit", { payload: Visit, success: Schema.Void }),
    HttpApiEndpoint.get("widget", "/from-phone/today", { query: { day: DayName }, success: Widget }),
    /** Answers with the day as it is then. */
    HttpApiEndpoint.post("widgetDrink", "/from-phone/water", {
      payload: Schema.Struct(NewDrink),
      success: Widget
    })
  )
  .middleware(PhoneKey) {}

export const MONEY_LIMITS = { amount: 1_000_000 } as const
const Francs = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MONEY_LIMITS.amount }))
/** A month, such as 2027-01. */
export const MonthName = Schema.String.check(Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])$/u))
/** Everyday spending and travel are measured against your bank's totals. Saving is what you put aside. */
export const PotKind = Schema.Literals(["living", "travel", "saving"])
export type PotKind = typeof PotKind.Type
export const SPENDING = [
  "Groceries",
  "Eating out",
  "Travel",
  "Transport",
  "Home and bills",
  "Health",
  "Software",
  "Shopping",
  "Fun",
  "Cash",
  "People",
  "Tax",
  "Other",
  "Put aside",
  "Money in"
] as const
export const SpendingKind = Schema.Literals(SPENDING)
export type SpendingKind = typeof SpendingKind.Type
export const Bank = Schema.Literals(["ZKB", "Revolut"])
export type Bank = typeof Bank.Type
/** What one kind came to in one month. Below zero if more came back than went out. */
export const Total = Schema.Struct({
  month: MonthName,
  kind: SpendingKind,
  amount: Schema.Int.check(Schema.isBetween({ minimum: -MONEY_LIMITS.amount, maximum: MONEY_LIMITS.amount }))
})
export type Total = typeof Total.Type

export const Pot = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: PotKind,
  monthly: Schema.Int,
  target: Schema.NullOr(Schema.Int),
  until: Schema.NullOr(MonthName),
  /** All that is in it now. */
  saved: Schema.Int
})
export type Pot = typeof Pot.Type
export const Bill = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  amount: Schema.Finite,
  due: DayName,
  paid: Schema.NullOr(DayName)
})
export type Bill = typeof Bill.Type

export const Money = Schema.Struct({
  /** What you usually get in a month. */
  pay: Schema.NullOr(Schema.Int),
  pots: Schema.Array(Pot),
  putAside: Schema.Array(Schema.Struct({ pot: Schema.String, month: MonthName, amount: Schema.Int })),
  /** The unpaid ones first, by when they are due. Then the last ones you paid. */
  bills: Schema.Array(Bill),
  spending: Schema.Array(Total)
})
export type Money = typeof Money.Type

const plan = { name: Name, monthly: Francs, target: Schema.NullOr(Francs), until: Schema.NullOr(MonthName) }
export const MoneyAction = Schema.TaggedUnion({
  SetPay: { amount: Francs },
  AddPot: { id: Id, kind: PotKind, before: Francs, ...plan },
  ChangePot: { id: Id, ...plan },
  RemovePot: { id: Id },
  /** What you put aside in one month. None takes it back. */
  PutAside: { pot: Id, month: MonthName, amount: Francs },
  AddBill: {
    id: Id,
    name: Name,
    amount: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: MONEY_LIMITS.amount })),
    due: DayName
  },
  MarkBill: { id: Id, paid: Schema.NullOr(DayName) },
  RemoveBill: { id: Id },
  KeepSpending: { bank: Bank, totals: Schema.Array(Total).check(Schema.isMaxLength(1000)) }
})
export type MoneyAction = typeof MoneyAction.Type

const readMoney = HttpApiEndpoint.get("readMoney", "/api/money", { success: Money })
const manageMoney = HttpApiEndpoint.post("manageMoney", "/api/money", { payload: MoneyAction, success: Schema.Void })

export class AppGroup extends HttpApiGroup.make("app")
  .add(
    read,
    act,
    readFood,
    eat,
    readHealth,
    readGerman,
    learn,
    readReading,
    noteReading,
    readWater,
    readMorning,
    markMorning,
    drink,
    readSleep,
    noteSleep,
    readPeople,
    readPerson,
    notePeople,
    readMoney,
    manageMoney,
    readChat,
    ask,
    tidyChat,
    readNudges,
    setNudges,
    tryNudge,
    readChatLink,
    keepChatLink,
    readClaude,
    allowClaude,
    stopClaude,
    undoClaude,
    readScreen,
    allowPhone,
    stopPhone,
    addDevice,
    signOut
  )
  .middleware(SignedIn) {}

/** What the app in the browser uses. */
export class BrowserApi extends HttpApi.make("HeadriseApp").add(DoorGroup, AppGroup) {}

export class HeadriseApi extends HttpApi.make("Headrise").add(
  HistoryGroup,
  DoorGroup,
  AppGroup,
  PairingGroup,
  PhoneGroup
) {}
