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

export class SignIn extends UiHttpApi.CommandService<SignIn>()("app/SignIn", {
  api: BrowserApi,
  client: Client,
  group: "door",
  endpoint: "signIn",
  invalidates: () => [ReadGym]
}) {}

export class SignOut extends UiHttpApi.CommandService<SignOut>()("app/SignOut", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "signOut",
  invalidates: () => [ReadGym]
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

/** Looks again, after an answer that shows this page is behind. */
export class LookAgain extends Command.Service<LookAgain>()("app/LookAgain", {
  success: Schema.Void,
  invalidates: () => [ReadGym]
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.void))
}

export const live = Layer.mergeAll(
  ReadGym.layer,
  SignIn.layer,
  SignOut.layer,
  Act.layer,
  AddDevice.layer,
  LookAgain.layer
).pipe(Layer.provide(Client.layer), Layer.provide(FetchHttpClient.layer))
