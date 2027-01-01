// What it feels like to note something: a short sound, a spring, a small buzz. After Kit Langton's Visual Effect
// (https://effect.kitlangton.com, MIT): the same five notes, soft triangle waves and springs, without its libraries.
import { Effect, Option, Schema } from "effect"
import { Command } from "effect/ui"

/** `log` is one more thing noted, `goal` is a whole goal reached, `back` takes something back. */
export const Feel = Schema.Struct({
  kind: Schema.Literals(["log", "goal", "back", "trouble"]),
  /** Rise from where you tapped, such as "+500 ml". */
  words: Schema.NullOr(Schema.String)
})
export type Feel = typeof Feel.Type

export const logged = (words: string | null = null): Feel => ({ kind: "log", words })
export const back: Feel = { kind: "back", words: null }
const trouble: Feel = { kind: "trouble", words: null }

/** A goal is reached once: by what takes you over it, not by what comes after. */
export const towards = (
  words: string,
  sum: { readonly before: number; readonly after: number; readonly goal: number },
  reached: string
): Feel => (sum.before < sum.goal && sum.after >= sum.goal ? { kind: "goal", words: reached } : logged(words))

export const Choice = Schema.Struct({ sound: Schema.Boolean, buzz: Schema.Boolean })
export type Choice = typeof Choice.Type

const KEY = "headrise-feel"

export const readChoice = (): Choice => {
  const both = { sound: true, buzz: true }
  try {
    const kept = Schema.decodeUnknownOption(Schema.fromJsonString(Choice))(localStorage.getItem(KEY))
    return Option.getOrElse(kept, () => both)
  } catch {
    return both
  }
}

/** Computers have the function but nothing that buzzes. */
export const canBuzz = () => "vibrate" in navigator && matchMedia("(pointer: coarse)").matches

// Sound

const PENTATONIC = [0, 2, 4, 7, 9] as const
const C4 = 261.63
/** Seconds without a sound after which the phone may rest its audio. */
const IDLE = 6

let choice: Choice | null = null
let audio: { readonly context: AudioContext; readonly out: AudioNode } | null = null
let latest: AudioNode | null = null
let step = 0

/** For what a browser may refuse: without sound there is still the rest. */
const never = () => null

const chosen = () => (choice ??= readChoice())

/** Noise between -1 and 1, the same each time. */
const noise = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43_758.5453
  return (x - Math.floor(x)) * 2 - 1
}

/** A small room: noise that fades away. */
const room = (context: AudioContext) => {
  const length = Math.round(context.sampleRate * 1.6)
  const buffer = context.createBuffer(2, length, context.sampleRate)
  for (const channel of [0, 1]) {
    buffer
      .getChannelData(channel)
      .set(Float32Array.from({ length }, (_, n) => noise(n + channel * length) * (1 - n / length) ** 3))
  }
  return new ConvolverNode(context, { buffer })
}

/** Browsers allow sound only after a tap, so this runs on each one. */
const wake = () => {
  if (audio === null) {
    const context = new AudioContext({ latencyHint: "interactive" })
    const out = new GainNode(context, { gain: 0.22 })
    const wet = new GainNode(context, { gain: 0.3 })
    out.connect(context.destination)
    out.connect(room(context)).connect(wet).connect(context.destination)
    audio = { context, out }
  }
  const { context } = audio
  // Silence that ends, unless another one began since.
  const silence = new ConstantSourceNode(context, { offset: 0 })
  latest = silence
  silence.addEventListener("ended", () => {
    if (latest === silence) {
      context.suspend().catch(never)
    }
  })
  silence.connect(context.destination)
  silence.start()
  silence.stop(context.currentTime + IDLE)
  context.resume().catch(never)
}

interface Note {
  /** Semitones above middle C. */
  readonly pitch: number
  /** Seconds from now. */
  readonly after?: number
  readonly loud?: number
  readonly long?: number
}

const ring = ({ pitch, after = 0, loud = 1, long = 0.9 }: Note) => {
  if (audio === null) {
    return
  }
  const { context, out } = audio
  const start = context.currentTime + after
  const oscillator = new OscillatorNode(context, { type: "triangle", frequency: C4 * 2 ** (pitch / 12) })
  const volume = new GainNode(context, { gain: 0 })
  volume.gain.setValueAtTime(0, start)
  volume.gain.linearRampToValueAtTime(loud, start + 0.01)
  volume.gain.exponentialRampToValueAtTime(loud * 0.18, start + 0.25)
  volume.gain.exponentialRampToValueAtTime(0.0001, start + long)
  oscillator.connect(volume).connect(out)
  oscillator.start(start)
  oscillator.stop(start + long)
}

/** Each thing you note goes one up the scale, over two octaves, and then begins again. */
const next = () => {
  const n = step
  step = (step + 1) % (PENTATONIC.length * 2)
  return (PENTATONIC[n % PENTATONIC.length] ?? 0) + 12 * Math.floor(n / PENTATONIC.length)
}

const notes = (kind: Feel["kind"]): ReadonlyArray<Note> => {
  switch (kind) {
    case "log": {
      return [{ pitch: next() }]
    }
    case "goal": {
      return [0, 4, 7, 12, 16].map((pitch, n) => ({ pitch, after: n * 0.085, loud: 0.8, long: n === 4 ? 2 : 1.2 }))
    }
    case "back": {
      return [
        { pitch: -5, loud: 0.5, long: 0.3 },
        { pitch: -12, after: 0.09, loud: 0.5, long: 0.35 }
      ]
    }
    case "trouble": {
      return [{ pitch: -17, loud: 0.9, long: 0.5 }]
    }
  }
}

/** The clock of sleeping audio stands still, so the notes wait until it is awake. */
const play = (kind: Feel["kind"]) => {
  wake()
  for (const note of notes(kind)) {
    ring(note)
  }
}

/** In ms. Chrome asks Android for its usual strength, so a phone's motor barely moves for less than about 30. */
const BUZZ = { log: 40, goal: [40, 60, 40, 60, 120], back: 30, trouble: [60, 60, 60] }
/** Long enough that not feeling it means that the phone holds it back. */
const LONG = 400

// Sight

/** What was tapped last, and where it was: it may be gone by the time it is saved. */
let tapped: { readonly element: Element; readonly at: DOMRect } | null = null

const show = ({ kind, words }: Feel) => {
  if (tapped === null) {
    return
  }
  const { element } = tapped
  const at = element.isConnected ? element.getBoundingClientRect() : tapped.at
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  const bouncy = getComputedStyle(document.documentElement).getPropertyValue("--bouncy").trim() || "ease-out"
  const over = (name: string, text = "") => {
    const piece = document.createElement("div")
    piece.className = name
    piece.ariaHidden = "true"
    piece.textContent = text
    document.body.append(piece)
    // Words stay inside the window, also above a button at its edge.
    const edge = text === "" ? 0 : piece.offsetWidth / 2 + 12
    piece.style.left = `${Math.min(Math.max(at.x + at.width / 2, edge), innerWidth - edge)}px`
    piece.style.top = `${Math.max(at.y + at.height / 2, 90)}px`
    return piece
  }
  const fly = (piece: Element, frames: Array<Keyframe>, options: KeyframeAnimationOptions) => {
    piece.animate(frames, options).addEventListener("finish", () => {
      piece.remove()
    })
  }

  if (words !== null) {
    const bubble = over(kind === "goal" ? "bubble goal" : "bubble", words)
    const place = (y: number, scale: number) => `translate(-50%, calc(-50% + ${y}px)) scale(${scale})`
    fly(
      bubble,
      still
        ? [
            { opacity: 0, transform: place(-52, 1) },
            { opacity: 1, transform: place(-52, 1), offset: 0.1 },
            { opacity: 1, transform: place(-52, 1), offset: 0.8 },
            { opacity: 0, transform: place(-52, 1) }
          ]
        : [
            { opacity: 0, transform: place(-8, 0.5), easing: bouncy },
            { opacity: 1, transform: place(-52, 1), offset: 0.45 },
            { opacity: 1, transform: place(-54, 1), offset: 0.75, easing: "ease-in" },
            { opacity: 0, transform: place(-84, 0.95) }
          ],
      { duration: kind === "goal" ? 2200 : 1300 }
    )
  }
  if (still) {
    return
  }

  if (kind === "trouble") {
    element.animate(
      [0, -7, 6, -4, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 380 }
    )
    return
  }
  if (kind === "back") {
    return
  }
  element.animate([{ boxShadow: "0 0 0 0 rgb(201 86 10 / 0.55)" }, { boxShadow: "0 0 0 16px rgb(201 86 10 / 0)" }], {
    duration: 650,
    easing: "ease-out"
  })
  if (kind === "goal") {
    for (let n = 0; n < 22; n++) {
      const angle = ((n + noise(n) * 0.3) / 22) * 2 * Math.PI
      const far = 105 + noise(n + 22) * 35
      const [x, y] = [Math.cos(angle) * far, Math.sin(angle) * far]
      fly(
        over("speck"),
        [
          { transform: "translate(-50%, -50%) scale(0.4)", opacity: 1, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" },
          {
            transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(1)`,
            opacity: 1,
            offset: 0.6,
            easing: "ease-in"
          },
          { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y + 40}px)) scale(0.3)`, opacity: 0 }
        ],
        { duration: 1150 + noise(n + 44) * 250 }
      )
    }
  }
}

/** Remembers what you tap, also when the keyboard does it. */
export const listen = () => {
  document.addEventListener(
    "click",
    ({ target }) => {
      const element = target instanceof Element ? target.closest("button, label") : null
      if (element === null) {
        return
      }
      tapped = { element, at: element.getBoundingClientRect() }
      if (chosen().sound) {
        wake()
      }
    },
    { capture: true }
  )
}

const perform = (feel: Feel) => {
  const { sound, buzz } = chosen()
  show(feel)
  if (buzz && canBuzz()) {
    navigator.vibrate(BUZZ[feel.kind])
  }
  // Last, since an old browser may have no audio.
  if (sound) {
    play(feel.kind)
  }
}

/** Decoration, so nothing that goes wrong here may look like something that was not saved. */
const safely = (run: () => void) => Effect.try({ try: run, catch: () => "refused" as const }).pipe(Effect.ignore)

export class Cheer extends Command.Service<Cheer>()("app/Cheer", {
  args: { feel: Feel },
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ feel }) =>
      safely(() => {
        perform(feel)
      })
    )
  )
}

export class SaveChoice extends Command.Service<SaveChoice>()("app/SaveChoice", {
  args: { choice: Choice },
  success: Schema.Void
}) {
  // Private windows may refuse to keep it. Then it lasts as long as the page does.
  static readonly layer = this.toLayer(
    Effect.succeed(({ choice: now }) =>
      safely(() => {
        const before = chosen()
        choice = now
        // Lets you hear or feel what you just turned on, and only that.
        if (now.sound && !before.sound) {
          play("log")
        }
        if (now.buzz && (!before.buzz || (now.sound && !before.sound))) {
          navigator.vibrate(BUZZ.log)
        }
        localStorage.setItem(KEY, JSON.stringify(now))
      })
    )
  )
}

/** One long buzz, to find out whether the phone lets any through. */
export class TryBuzz extends Command.Service<TryBuzz>()("app/TryBuzz", { success: Schema.Void }) {
  static readonly layer = this.toLayer(
    Effect.succeed(() =>
      safely(() => {
        navigator.vibrate(LONG)
      })
    )
  )
}

export const cheer = (feel: Feel) => Cheer.make({ feel }).pipe(Command.asNoop)
export const oops = cheer(trouble)
