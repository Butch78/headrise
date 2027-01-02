import { Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Episode } from "../src/api.ts"
import { ReadPodcast } from "./client.ts"
import { Icon } from "./icons.ts"
import { dayName, shown } from "./parts.ts"
import { AHEAD, BACK, changes, control, Now, SHOW, SPEEDS, spotOf } from "./player.ts"
import { AppRoute } from "./routes.ts"

/** 1:02:05 */
export const clock = (seconds: number) => {
  const all = Math.max(Math.floor(seconds), 0)
  const two = (n: number) => String(n).padStart(2, "0")
  const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60]
  return h === 0 ? `${m}:${two(s)}` : `${h}:${two(m)}:${two(s)}`
}

/** 2 h 17 min */
export const long = (seconds: number) => {
  const minutes = Math.max(Math.round(seconds / 60), 1)
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter((part) => part !== false).join(" ")
}

/** How long an episode is, or how much of it you still have to hear. */
export const leftOf = ({ id, length }: Episode, spots: Now["spots"]): string | null => {
  const spot = spotOf(spots, id)
  if (spot?.done === true) {
    return "Played"
  }
  return length === null ? null : spot === undefined || spot.at < 1 ? long(length) : `${long(length - spot.at)} left`
}

const nextSpeed = (speed: number) => SPEEDS.find((one) => one > speed) ?? SPEEDS[0]

export const PodcastMessage = UiSchema.TaggedEnum({
  Changed: { now: Now },
  ClickedEpisode: { episode: Episode },
  ClickedToggle: {},
  ClickedSkip: { by: Schema.Finite },
  Dragged: { to: Schema.Finite },
  Dropped: { to: Schema.Finite },
  ClickedSpeed: {}
})

const playing = Subscription.make("player", changes.pipe(Stream.map((now) => PodcastMessage.Changed({ now }))))

const PlayButton = <M>(h: Html.H<M>, { playing }: Now, message: M) =>
  h.button
    .class("main play")
    .attrs({ type: "button", "aria-label": playing ? "Pause" : "Play" })
    .on("click", message)
    .children(Icon(h, playing ? "Pause" : "Play"))

export const PodcastPage = Html.component({
  name: "PodcastPage",
  props: Schema.Struct({ initialNow: Now }),
  model: Schema.Struct({
    now: Now,
    /** Where the slider is while you hold it. */
    dragged: Schema.NullOr(Schema.Finite)
  }),
  message: PodcastMessage,
  queries: { episodes: { query: ReadPodcast, args: () => ({}) } }
}).make({
  init: ($) => ({ now: $.props.initialNow, dragged: null }),
  subscriptions: () => [playing],
  update: ($, message) =>
    PodcastMessage.match(message, {
      Changed: ({ now }) => $.evolve({ now }),
      ClickedEpisode: ({ episode }) => $.run(control({ _tag: "Play", episode })),
      ClickedToggle: () => $.run(control({ _tag: "Toggle" })),
      ClickedSkip: ({ by }) => $.run(control({ _tag: "Skip", by })),
      Dragged: ({ to }) => $.evolve({ dragged: to }),
      Dropped: ({ to }) => $.evolve({ dragged: null }).run(control({ _tag: "Seek", to })),
      ClickedSpeed: () => $.run(control({ _tag: "SetSpeed", speed: nextSpeed($.model.now.speed) }))
    }),
  view: (h, { now, dragged }) => {
    const { episode, length, speed, spots } = now
    const at = dragged ?? now.at
    const skip = (by: number, label: string) =>
      h.button
        .attrs({ type: "button", "aria-label": label })
        .on("click", PodcastMessage.ClickedSkip({ by }))
        .children(`${by < 0 ? "−" : "+"}${Math.abs(by)} s`)

    return h.main(
      h.header(h.h1(SHOW)),
      now.trouble &&
        h.p
          .class("trouble")
          .attr("role", "alert")
          .children("That could not be played. Check your connection and tap play again."),
      episode !== null &&
        h.section
          .class("listen")
          .attr("aria-label", "Player")
          .children(
            h.h2(episode.title),
            length !== null &&
              h.div(
                h.input
                  .attrs({
                    type: "range",
                    min: "0",
                    max: String(Math.floor(length)),
                    step: "1",
                    "aria-label": "Position",
                    "aria-valuetext": `${clock(at)} of ${clock(length)}`
                  })
                  .value(String(Math.floor(at)))
                  .on("input", ({ value }) => PodcastMessage.Dragged({ to: Number(value) }))
                  .on("change", ({ value }) => PodcastMessage.Dropped({ to: Number(value) })),
                h.p.class("soft").children(h.span(clock(at)), h.span(`−${clock(length - at)}`))
              ),
            h.div.class("controls").children(
              skip(-BACK, `Back ${BACK} seconds`),
              PlayButton(h, now, PodcastMessage.ClickedToggle()),
              skip(AHEAD, `Ahead ${AHEAD} seconds`),
              h.button
                .attrs({ type: "button", "aria-label": `Speed ${speed}` })
                .on("click", PodcastMessage.ClickedSpeed())
                .children(`${speed}×`)
            )
          ),
      AsyncResult.match(h.queries.episodes, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("The episodes could not be loaded. Try again later."),
        onSuccess: ({ value }) =>
          h.ul.class("episodes").children(
            value
              .filter(({ id }) => id !== episode?.id)
              .map((one) =>
                h.li.key(one.id).children(
                  h.button
                    .attr("type", "button")
                    .on("click", PodcastMessage.ClickedEpisode({ episode: one }))
                    .children(
                      h.strong(one.title),
                      h.span(
                        [shown(dayName(new Date(one.at))), leftOf(one, spots)]
                          .filter((part) => part !== null)
                          .join(" · ")
                      )
                    )
                )
              )
          )
      })
    )
  }
})

/** On every other page while you listen. */
export const PlayerBar = Html.component({
  name: "PlayerBar",
  props: Schema.Struct({ initialNow: Now }),
  model: Schema.Struct({ now: Now }),
  message: PodcastMessage
}).make({
  init: ($) => ({ now: $.props.initialNow }),
  subscriptions: () => [playing],
  update: ($, message) =>
    message._tag === "Changed"
      ? $.evolve({ now: message.now })
      : message._tag === "ClickedToggle"
        ? $.run(control({ _tag: "Toggle" }))
        : $.model,
  view: (h, { now }) =>
    h.div
      .class("player")
      .children(
        now.on && now.episode !== null && h.a.attr("href", AppRoute.Podcast.href()).children(now.episode.title),
        now.on && now.episode !== null && PlayButton(h, now, PodcastMessage.ClickedToggle())
      )
})
