// Sends a notification to a browser, by the web push standard: signed so that its push service knows who sends
// (RFC 8292), and encrypted so that only the browser can read it (RFC 8291). Only what every Worker has built in.
import { Effect, Redacted } from "effect"

import type { Device } from "./api.ts"

export type Post = (url: string, init: RequestInit) => Promise<Response>
export const post: Post = (url, init) => fetch(url, init)

/** What the service worker in app/public/sw.js shows. */
export interface Message {
  readonly title: string
  readonly body: string
  /** The page that it opens. */
  readonly page: string
  /** A new one replaces an old one with the same tag. */
  readonly tag: string
}

/** Who sends, for the push services. They only want an address, and it is not about you. */
const SENDER = "https://github.com/Butch78/headrise"
/** Seconds after which a phone that was off need not hear it any more. */
const KEEP = 2 * 3600

const P256 = { name: "ECDSA", namedCurve: "P-256" } as const
const bytes = (text: string) => new TextEncoder().encode(text)
const letters = (data: ArrayBuffer | Uint8Array) =>
  new Uint8Array(data).toBase64({ alphabet: "base64url", omitPadding: true })
const unletters = (text: string) => Uint8Array.fromBase64(text, { alphabet: "base64url" })
const join = (...parts: ReadonlyArray<Uint8Array>) => {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

const derive = async (
  secret: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number
) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt, info },
      await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]),
      length * 8
    )
  )

// A private key in PKCS #8 is these bytes and then the number itself.
const BEFORE = Uint8Array.fromHex("3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420")

/** The key that signs. It comes from the Worker's secret token, so there is no second secret to keep, and it is
    written nowhere. A new token makes a new key, and then each browser has to turn notifications on again. */
export const signer = async (token: Redacted.Redacted) => {
  const number = await derive(
    bytes(Redacted.value(token)),
    new Uint8Array(),
    bytes("Headrise: signs notifications, 1"),
    32
  )
  const whole = await crypto.subtle.importKey("pkcs8", join(BEFORE, number), P256, true, ["sign"])
  const { x, y } = await crypto.subtle.exportKey("jwk", whole)
  if (x === undefined || y === undefined) {
    throw new TypeError("The key has no public half")
  }
  return { sign: whole, key: letters(join(Uint8Array.of(4), unletters(x), unletters(y))) }
}

const signed = async ({ sign, key }: Awaited<ReturnType<typeof signer>>, endpoint: string, now: number) => {
  const part = (value: unknown) => letters(bytes(JSON.stringify(value)))
  const claims = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: SENDER })}`
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, sign, bytes(claims))
  return `vapid t=${claims}.${letters(signature)}, k=${key}`
}

/** Every message has its own key pair and salt. They are given only in the tests. */
export const encrypt = async (
  { p256dh, auth }: Pick<Device, "p256dh" | "auth">,
  text: string,
  salt: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(16)),
  pair?: CryptoKeyPair
) => {
  const ECDH = { name: "ECDH", namedCurve: "P-256" } as const
  const mine = pair ?? (await crypto.subtle.generateKey(ECDH, true, ["deriveBits"]))
  const theirs = unletters(p256dh)
  const sender = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey))
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, ECDH, false, []) },
      mine.privateKey,
      256
    )
  )
  const secret = await derive(shared, unletters(auth), join(bytes("WebPush: info\0"), theirs, sender), 32)
  const key = await crypto.subtle.importKey(
    "raw",
    await derive(secret, salt, bytes("Content-Encoding: aes128gcm\0"), 16),
    "AES-GCM",
    false,
    ["encrypt"]
  )
  const iv = await derive(secret, salt, bytes("Content-Encoding: nonce\0"), 12)
  // A 2 ends the last, and here the only, record.
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(bytes(text), Uint8Array.of(2)))
  )
  // The salt, the size of a record (4096), and who sends.
  return join(salt, Uint8Array.of(0, 0, 16, 0, sender.length), sender, sealed)
}

/** "gone" is for good: the browser took back its permission or was removed. */
export const send = Effect.fnUntraced(function* (
  token: Redacted.Redacted,
  device: Device,
  message: Message,
  now: number,
  post: Post
) {
  const once = Effect.tryPromise({
    try: async () => {
      const body = await encrypt(device, JSON.stringify(message))
      const { status } = await post(device.endpoint, {
        method: "POST",
        // Followed, a redirect could lead anywhere.
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: await signed(await signer(token), device.endpoint, now),
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(KEEP),
          // A phone that lies still would otherwise wait until you pick it up.
          Urgency: "high"
        },
        body
      })
      return status
    },
    catch: () => "trouble" as const
  }).pipe(Effect.orElseSucceed(() => 0))
  let status = yield* once
  if (status === 0 || status >= 500) {
    status = yield* once
  }
  if (status >= 200 && status < 300) {
    return "sent" as const
  }
  if (status === 404 || status === 410) {
    return "gone" as const
  }
  yield* Effect.logError(`The push service answered ${status}`)
  return "trouble" as const
})
