// Plays a podcast. The sound belongs to the window and not to a page, so it goes on while you look at another one, and
// on a phone also with the screen off. Where you stopped is kept in this browser.
import { Effect, Option, Queue, Schema, Stream } from "effect"
import { Command } from "effect/ui"

import { Episode } from "../src/api.ts"

export const SHOW = "The Shotgun Start"
export const BACK = 15
export const AHEAD = 30
export const SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const

/** Where you stopped in an episode, in seconds, or that you heard all of it. */
const Spot = Schema.Struct({ id: Schema.String, at: Schema.Finite, done: Schema.Boolean })
type Spot = typeof Spot.Type

const Kept = Schema.Struct({
  /** What you listened to last. Null once it is over. */
  episode: Schema.NullOr(Episode),
  speed: Schema.Finite,
  /** The latest last. */
  spots: Schema.Array(Spot)
})

export const Now = Schema.Struct({
  ...Kept.fields,
  /** Whether it was started since the app was opened. */
  on: Schema.Boolean,
  playing: Schema.Boolean,
  /** Seconds. */
  at: Schema.Finite,
  length: Schema.NullOr(Schema.Finite),
  trouble: Schema.Boolean
})
export type Now = typeof Now.Type

const KEY = "headrise-podcast"
/** Older spots are of episodes that are no longer listed. */
const SPOTS = 50
/** Seconds of playing after which the spot is kept again, in case the phone closes the app. */
const OFTEN = 5

export const spotOf = (spots: ReadonlyArray<Spot>, id: string) => spots.find((spot) => spot.id === id)

export const withSpot = (spots: ReadonlyArray<Spot>, spot: Spot): ReadonlyArray<Spot> =>
  [...spots.filter(({ id }) => id !== spot.id), spot].slice(-SPOTS)

const readKept = (): typeof Kept.Type => {
  const none = { episode: null, speed: 1, spots: [] }
  try {
    return Option.getOrElse(
      Schema.decodeUnknownOption(Schema.fromJsonString(Kept))(localStorage.getItem(KEY)),
      () => none
    )
  } catch {
    return none
  }
}

let now: Now | null = null
let audio: HTMLAudioElement | null = null
let keptAt = 0
const listeners = new Set<(now: Now) => void>()

export const readNow = (): Now => {
  if (now === null) {
    const kept = readKept()
    const { episode, spots } = kept
    now = {
      ...kept,
      on: false,
      playing: false,
      at: episode === null ? 0 : (spotOf(spots, episode.id)?.at ?? 0),
      length: episode?.length ?? null,
      trouble: false
    }
  }
  return now
}

const change = (part: Partial<Now>) => {
  now = { ...readNow(), ...part }
  for (const tell of listeners) {
    tell(now)
  }
}

const keep = () => {
  const { episode, at, speed, spots: before } = readNow()
  const spots = episode === null ? before : withSpot(before, { id: episode.id, at, done: false })
  keptAt = at
  change({ spots })
  try {
    localStorage.setItem(KEY, JSON.stringify({ episode, speed, spots }))
  } catch {
    // Private windows may refuse. Then it lasts as long as the window does.
  }
}

/** For the controls on the lock screen. */
const tellPhone = () => {
  const { at, length, speed } = readNow()
  if (length !== null && length > 0) {
    navigator.mediaSession.setPositionState({
      duration: length,
      playbackRate: speed,
      position: Math.min(Math.max(at, 0), length)
    })
  }
}

const seek = (to: number) => {
  const { length, on } = readNow()
  const at = Math.min(Math.max(to, 0), length ?? to)
  if (on && audio !== null) {
    audio.currentTime = at
  }
  change({ at })
  keep()
  tellPhone()
}

const failed = () => {
  change({ playing: false, trouble: true })
}

const resume = () => {
  // What the browser refuses comes as an error of its own, or here if it may not start by itself.
  audio?.play().catch((error: unknown) => {
    // Another tap came first.
    if (!(error instanceof DOMException && error.name === "AbortError")) {
      failed()
    }
  })
}

const begin = (episode: Episode, at: number) => {
  const player = element()
  const { speed } = readNow()
  player.src = episode.url
  player.defaultPlaybackRate = speed
  player.playbackRate = speed
  player.currentTime = at
  change({ episode, at, length: episode.length, on: true, trouble: false })
  keep()
  navigator.mediaSession.metadata = new MediaMetadata({
    title: episode.title,
    artist: SHOW,
    artwork: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }]
  })
  resume()
}

const toggle = () => {
  const { at, episode, on, playing, trouble } = readNow()
  if (playing) {
    audio?.pause()
  } else if (on && !trouble) {
    resume()
  } else if (episode !== null) {
    begin(episode, at)
  }
}

const element = (): HTMLAudioElement => {
  if (audio !== null) {
    return audio
  }
  const player = new Audio()
  audio = player
  player.addEventListener("play", () => {
    change({ playing: true, trouble: false })
  })
  player.addEventListener("pause", () => {
    change({ playing: false })
    keep()
  })
  player.addEventListener("timeupdate", () => {
    const { currentTime, readyState } = player
    // Before it is loaded, and after it broke off, the time there says nothing.
    if (readyState === 0 || player.error !== null || Math.floor(currentTime) === Math.floor(readNow().at)) {
      return
    }
    change({ at: currentTime })
    if (Math.abs(currentTime - keptAt) >= OFTEN) {
      keep()
    }
  })
  player.addEventListener("durationchange", () => {
    if (Number.isFinite(player.duration)) {
      change({ length: player.duration })
      tellPhone()
    }
  })
  player.addEventListener("ended", () => {
    const { episode, spots } = readNow()
    if (episode !== null) {
      change({
        spots: withSpot(spots, { id: episode.id, at: 0, done: true }),
        episode: null,
        on: false,
        playing: false,
        at: 0
      })
      keep()
      navigator.mediaSession.metadata = null
    }
  })
  player.addEventListener("error", failed)
  const session = navigator.mediaSession
  session.setActionHandler("play", resume)
  session.setActionHandler("pause", () => {
    player.pause()
  })
  session.setActionHandler("seekbackward", () => {
    seek(readNow().at - BACK)
  })
  session.setActionHandler("seekforward", () => {
    seek(readNow().at + AHEAD)
  })
  session.setActionHandler("seekto", ({ seekTime }) => {
    if (seekTime !== undefined) {
      seek(seekTime)
    }
  })
  addEventListener("pagehide", keep)
  return player
}

export const Action = Schema.TaggedUnion({
  /** From where you stopped. */
  Play: { episode: Episode },
  Toggle: {},
  Skip: { by: Schema.Finite },
  Seek: { to: Schema.Finite },
  SetSpeed: { speed: Schema.Finite }
})
export type Action = typeof Action.Type

const act = (action: Action) => {
  switch (action._tag) {
    case "Play": {
      const { episode } = action
      const { episode: current, spots } = readNow()
      if (current?.id === episode.id) {
        toggle()
      } else {
        // The one before is kept where it was.
        keep()
        begin(episode, spotOf(spots, episode.id)?.at ?? 0)
      }
      return
    }
    case "Toggle": {
      toggle()
      return
    }
    case "Skip": {
      seek(readNow().at + action.by)
      return
    }
    case "Seek": {
      seek(action.to)
      return
    }
    case "SetSpeed": {
      if (audio !== null) {
        audio.defaultPlaybackRate = action.speed
        audio.playbackRate = action.speed
      }
      change({ speed: action.speed })
      keep()
      tellPhone()
    }
  }
}

export class Control extends Command.Service<Control>()("app/Control", {
  args: { action: Action },
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ action }) =>
      Effect.sync(() => {
        act(action)
      })
    )
  )
}

export const control = (action: Action) => Control.make({ action }).pipe(Command.asNoop)

/** What is playing, now and after each change. */
export const changes: Stream.Stream<Now> = Stream.callback((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const tell = (now: Now) => {
        Queue.offerUnsafe(queue, now)
      }
      listeners.add(tell)
      tell(readNow())
      return tell
    }),
    (tell) => Effect.sync(() => listeners.delete(tell))
  )
)
