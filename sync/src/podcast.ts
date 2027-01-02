// The newest episodes of one podcast, from its public feed. The browser plays them from where the show keeps them.
import { Effect, Stream } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

import type { Episode } from "./api.ts"

/** The Shotgun Start, by Fried Egg Golf. */
export const FEED =
  "https://www.omnycontent.com/d/playlist/e73c998e-6e60-432f-8610-ae210140c5b1/515d2905-7975-4b85-a224-b43601500d1e/3ecdf081-be76-4016-acac-b43601500d26/podcast.rss"

/** About a month of them. */
const MOST = 15
const END = "</item>"

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

const plain = (xml: string) =>
  xml
    .trim()
    .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/u, "$1")
    .replaceAll(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(amp|lt|gt|quot|apos));/giu, (_, ten, hex, name) =>
      name === undefined
        ? String.fromCodePoint(ten === undefined ? Number.parseInt(String(hex), 16) : Number(ten))
        : (NAMED[String(name).toLowerCase()] ?? "")
    )
    .trim()

/** Seconds, from "8238" or "2:17:18". */
const seconds = (text: string) => text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0)

/** The episodes that are whole in this much of a feed, the newest first. One that cannot be played is left out. */
export const episodesOf = (feed: string): ReadonlyArray<Episode> =>
  feed
    .split(END)
    .slice(0, -1)
    .flatMap((part) => {
      const item = part.slice(part.lastIndexOf("<item"))
      const inside = (tag: string) =>
        plain(new RegExp(`<${tag}(?: [^>]*)?>([\\s\\S]*?)</${tag}>`, "u").exec(item)?.[1] ?? "")
      const url = plain(/<enclosure [^>]*?\burl="([^"]*)"/u.exec(item)?.[1] ?? "")
      const at = Date.parse(inside("pubDate"))
      const length = seconds(inside("itunes:duration"))
      const [id, title] = [inside("guid"), inside("title")]
      return id === "" || title === "" || !url.startsWith("https://") || Number.isNaN(at)
        ? []
        : [{ id, title, at, url, length: length > 0 ? Math.round(length) : null }]
    })
    .slice(0, MOST)

/** Stops once there are enough: the whole feed goes back years. */
export const read = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient
  const response = yield* http.get(FEED).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))
  const feed = yield* response.stream.pipe(
    Stream.decodeText(),
    Stream.scan(
      () => "",
      (all, more) => all + more
    ),
    Stream.takeUntil((all) => all.split(END).length > MOST),
    Stream.runLast
  )
  return episodesOf(feed._tag === "Some" ? feed.value : "")
}).pipe(Effect.timeout("15 seconds"))

export * as Podcast from "./podcast.ts"
