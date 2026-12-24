// How the app talks to the Worker that served it.
import { Context, Effect, Layer, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Command, UiHttpApi } from "effect/ui"
import { BrowserApi } from "../src/api.ts"

export class Client extends Context.Service<Client, HttpApiClient.ForApi<typeof BrowserApi>>()("app/Client") {
  static readonly layer = Layer.effect(Client, HttpApiClient.make(BrowserApi))
}

export class ReadGym extends UiHttpApi.QueryService<ReadGym>()("app/ReadGym", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "read",
  staleTime: "10 seconds"
}) {}

export class ReadFood extends UiHttpApi.QueryService<ReadFood>()("app/ReadFood", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readFood",
  staleTime: "10 seconds"
}) {}

export class ReadHealth extends UiHttpApi.QueryService<ReadHealth>()("app/ReadHealth", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readHealth",
  staleTime: "1 minute"
}) {}

export class ReadGerman extends UiHttpApi.QueryService<ReadGerman>()("app/ReadGerman", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readGerman",
  staleTime: "10 seconds"
}) {}

export class Learn extends UiHttpApi.CommandService<Learn>()("app/Learn", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "learn",
  invalidates: () => [ReadGerman]
}) {}

export class Eat extends UiHttpApi.CommandService<Eat>()("app/Eat", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "eat",
  invalidates: () => [ReadFood]
}) {}

export class SignIn extends UiHttpApi.CommandService<SignIn>()("app/SignIn", {
  api: BrowserApi,
  client: Client,
  group: "door",
  endpoint: "signIn",
  invalidates: () => [ReadGym, ReadFood, ReadHealth, ReadGerman]
}) {}

export class SignOut extends UiHttpApi.CommandService<SignOut>()("app/SignOut", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "signOut",
  invalidates: () => [ReadGym, ReadFood, ReadHealth, ReadGerman]
}) {}

export class Act extends UiHttpApi.CommandService<Act>()("app/Act", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "act",
  invalidates: () => [ReadGym]
}) {}

export class AddDevice extends UiHttpApi.CommandService<AddDevice>()("app/AddDevice", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "addDevice"
}) {}

const newId = () => crypto.randomUUID().replaceAll("-", "")

export class NewIds extends Command.Service<NewIds>()("app/NewIds", {
  args: { count: Schema.Int },
  success: Schema.Array(Schema.String)
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ count }) => Effect.sync(() => Array.from({ length: count }, newId)))
  )
}

/** Reads German aloud, with the voice of the phone or computer. */
export class Say extends Command.Service<Say>()("app/Say", {
  args: { text: Schema.String },
  success: Schema.Void
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ text }) =>
    Effect.sync(() => {
      const spoken = new SpeechSynthesisUtterance(text)
      spoken.lang = "de-DE"
      spoken.rate = 0.9
      speechSynthesis.cancel()
      speechSynthesis.speak(spoken)
    })
  ))
}

/** An id for something new. */
export class NewId extends Command.Service<NewId>()("app/NewId", {
  success: Schema.String
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.sync(newId)))
}

/** Looks again, after an answer that shows this page is behind. */
export class LookAgain extends Command.Service<LookAgain>()("app/LookAgain", {
  success: Schema.Void,
  invalidates: () => [ReadGym, ReadFood, ReadHealth, ReadGerman]
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.void))
}

export const live = Layer.mergeAll(
  ReadGym.layer,
  ReadFood.layer,
  ReadHealth.layer,
  ReadGerman.layer,
  Learn.layer,
  NewIds.layer,
  Say.layer,
  Eat.layer,
  NewId.layer,
  SignIn.layer,
  SignOut.layer,
  Act.layer,
  AddDevice.layer,
  LookAgain.layer
).pipe(Layer.provide(Client.layer), Layer.provide(FetchHttpClient.layer))
