// What this browser has to say about notifications.
import { Effect, Schema } from "effect"
import { Command } from "effect/ui"

import { Device } from "../src/api.ts"

export const Standing = Schema.Struct({
  /** "none" is a browser that cannot. */
  permission: Schema.Literals(["default", "granted", "denied", "none"]),
  /** Whether the app was opened from the home screen. */
  installed: Schema.Boolean
})
export type Standing = typeof Standing.Type

export const readStanding = (): Standing => ({
  permission:
    "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis
      ? Notification.permission
      : "none",
  installed: matchMedia("(display-mode: standalone)").matches
})

/** The browser answers null when you did not allow it. */
const subscribe = async (key: string): Promise<Device | null> => {
  if ((await Notification.requestPermission()) !== "granted") {
    return null
  }
  await navigator.serviceWorker.register("/sw.js")
  const { pushManager } = await navigator.serviceWorker.ready
  // One for an older key would be refused.
  const older = await pushManager.getSubscription()
  await older?.unsubscribe()
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  const { endpoint, keys } = subscription.toJSON()
  const [p256dh, auth] = [keys?.["p256dh"], keys?.["auth"]]
  if (endpoint === undefined || p256dh === undefined || auth === undefined) {
    throw new TypeError("The browser gave no address or keys")
  }
  return { endpoint, p256dh, auth }
}

export class Subscribe extends Command.Service<Subscribe>()("app/Subscribe", {
  args: { key: Schema.String },
  success: Schema.NullOr(Device),
  error: Schema.Literal("trouble")
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ key }) => Effect.tryPromise({ try: () => subscribe(key), catch: () => "trouble" as const }))
  )
}
