// How the app talks to the Worker that served it.
import { Context, Effect, Layer, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Command, UiHttpApi } from "effect/ui"

import { BrowserApi } from "../src/api.ts"

export class Client extends Context.Service<Client, HttpApiClient.ForApi<typeof BrowserApi>>()(
  "headrise-sync/app/client"
) {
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

export class ReadReading extends UiHttpApi.QueryService<ReadReading>()("app/ReadReading", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readReading",
  staleTime: "10 seconds"
}) {}

export class ReadWater extends UiHttpApi.QueryService<ReadWater>()("app/ReadWater", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readWater",
  staleTime: "10 seconds"
}) {}

export class ReadSleep extends UiHttpApi.QueryService<ReadSleep>()("app/ReadSleep", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readSleep",
  staleTime: "10 seconds"
}) {}

export class NoteSleep extends UiHttpApi.CommandService<NoteSleep>()("app/NoteSleep", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "noteSleep",
  invalidates: () => [ReadSleep]
}) {}

export class Drink extends UiHttpApi.CommandService<Drink>()("app/Drink", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "drink",
  invalidates: () => [ReadWater],
  // Shown at once, and taken back by itself if it cannot be saved.
  optimistic: ({ payload }) =>
    payload._tag === "Drink"
      ? [
          ReadWater.patch({ query: { day: payload.day } }, (water) => ({
            ...water,
            drinks: [...water.drinks, { id: payload.id, ml: payload.ml }]
          }))
        ]
      : [ReadWater.patchAll((water) => ({ ...water, drinks: water.drinks.filter(({ id }) => id !== payload.id) }))]
}) {}

export class ReadMorning extends UiHttpApi.QueryService<ReadMorning>()("app/ReadMorning", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readMorning",
  staleTime: "10 seconds"
}) {}

export class MarkMorning extends UiHttpApi.CommandService<MarkMorning>()("app/MarkMorning", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "markMorning",
  invalidates: () => [ReadMorning],
  optimistic: ({ payload: { day, done, step } }) => [
    ReadMorning.patch({ query: { day } }, (morning) => {
      if (step === undefined) {
        return { ...morning, done }
      }
      const others = morning.steps.filter((one) => one !== step)
      return { ...morning, steps: done ? [...others, step] : others }
    })
  ]
}) {}

export class NoteReading extends UiHttpApi.CommandService<NoteReading>()("app/NoteReading", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "noteReading",
  invalidates: () => [ReadReading]
}) {}

export class ReadPodcast extends UiHttpApi.QueryService<ReadPodcast>()("app/ReadPodcast", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readPodcast",
  staleTime: "5 minutes"
}) {}

export class ReadPeople extends UiHttpApi.QueryService<ReadPeople>()("app/ReadPeople", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readPeople",
  staleTime: "10 seconds"
}) {}

export class ReadPerson extends UiHttpApi.QueryService<ReadPerson>()("app/ReadPerson", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readPerson",
  staleTime: "10 seconds"
}) {}

export class NotePeople extends UiHttpApi.CommandService<NotePeople>()("app/NotePeople", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "notePeople",
  invalidates: () => [ReadPeople, ReadPerson]
}) {}

export class ReadMoney extends UiHttpApi.QueryService<ReadMoney>()("app/ReadMoney", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readMoney",
  staleTime: "10 seconds"
}) {}

export class ManageMoney extends UiHttpApi.CommandService<ManageMoney>()("app/ManageMoney", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "manageMoney",
  invalidates: () => [ReadMoney]
}) {}

export class ReadChat extends UiHttpApi.QueryService<ReadChat>()("app/ReadChat", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readChat",
  staleTime: "10 seconds"
}) {}

export class Ask extends UiHttpApi.CommandService<Ask>()("app/Ask", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "ask",
  invalidates: () => [ReadChat]
}) {}

export class TidyChat extends UiHttpApi.CommandService<TidyChat>()("app/TidyChat", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "tidyChat",
  invalidates: () => [ReadChat]
}) {}

export class ReadNudges extends UiHttpApi.QueryService<ReadNudges>()("app/ReadNudges", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readNudges",
  staleTime: "10 seconds"
}) {}

export class SetNudges extends UiHttpApi.CommandService<SetNudges>()("app/SetNudges", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "setNudges",
  invalidates: () => [ReadNudges]
}) {}

export class TryNudge extends UiHttpApi.CommandService<TryNudge>()("app/TryNudge", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "tryNudge",
  invalidates: () => [ReadNudges]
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
  // A coffee is a drink too.
  invalidates: () => [ReadFood, ReadWater],
  optimistic: ({ payload }) => {
    switch (payload._tag) {
      case "Eat": {
        return [
          ReadFood.patch({ query: { day: payload.day } }, (food) => ({
            ...food,
            eaten: [...food.eaten, { id: payload.id, ...payload.portion }]
          }))
        ]
      }
      case "Remove": {
        return [ReadFood.patchAll((food) => ({ ...food, eaten: food.eaten.filter(({ id }) => id !== payload.id) }))]
      }
      default: {
        return []
      }
    }
  }
}) {}

export class ReadClaude extends UiHttpApi.QueryService<ReadClaude>()("app/ReadClaude", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readClaude",
  staleTime: "10 seconds"
}) {}

export class AllowClaude extends UiHttpApi.CommandService<AllowClaude>()("app/AllowClaude", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "allowClaude"
}) {}

export class StopClaude extends UiHttpApi.CommandService<StopClaude>()("app/StopClaude", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "stopClaude",
  invalidates: () => [ReadClaude]
}) {}

export class UndoClaude extends UiHttpApi.CommandService<UndoClaude>()("app/UndoClaude", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "undoClaude",
  invalidates: () => [ReadClaude, ReadFood, ReadWater, ReadSleep, ReadReading]
}) {}

export class ReadChatLink extends UiHttpApi.QueryService<ReadChatLink>()("app/ReadChatLink", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readChatLink",
  staleTime: "1 minute"
}) {}

export class KeepChatLink extends UiHttpApi.CommandService<KeepChatLink>()("app/KeepChatLink", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "keepChatLink",
  invalidates: () => [ReadChatLink]
}) {}

export class ReadScreen extends UiHttpApi.QueryService<ReadScreen>()("app/ReadScreen", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "readScreen",
  staleTime: "1 minute"
}) {}

export class AllowPhone extends UiHttpApi.CommandService<AllowPhone>()("app/AllowPhone", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "allowPhone",
  invalidates: () => [ReadScreen]
}) {}

export class StopPhone extends UiHttpApi.CommandService<StopPhone>()("app/StopPhone", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "stopPhone",
  invalidates: () => [ReadScreen]
}) {}

export class SignIn extends UiHttpApi.CommandService<SignIn>()("app/SignIn", {
  api: BrowserApi,
  client: Client,
  group: "door",
  endpoint: "signIn",
  invalidates: () => [
    ReadGym,
    ReadFood,
    ReadHealth,
    ReadGerman,
    ReadReading,
    ReadPodcast,
    ReadWater,
    ReadMorning,
    ReadSleep,
    ReadPeople,
    ReadPerson,
    ReadMoney,
    ReadChat,
    ReadNudges,
    ReadClaude,
    ReadScreen,
    ReadChatLink
  ]
}) {}

export class SignOut extends UiHttpApi.CommandService<SignOut>()("app/SignOut", {
  api: BrowserApi,
  client: Client,
  group: "app",
  endpoint: "signOut",
  invalidates: () => [
    ReadGym,
    ReadFood,
    ReadHealth,
    ReadGerman,
    ReadReading,
    ReadPodcast,
    ReadWater,
    ReadMorning,
    ReadSleep,
    ReadPeople,
    ReadPerson,
    ReadMoney,
    ReadChat,
    ReadNudges,
    ReadClaude,
    ReadScreen,
    ReadChatLink
  ]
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

/** An id for something new. */
export class NewId extends Command.Service<NewId>()("app/NewId", {
  success: Schema.String
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.sync(() => crypto.randomUUID().replaceAll("-", ""))))
}

/** Looks again, after an answer that shows this page is behind. */
export class LookAgain extends Command.Service<LookAgain>()("app/LookAgain", {
  success: Schema.Void,
  invalidates: () => [
    ReadGym,
    ReadFood,
    ReadHealth,
    ReadGerman,
    ReadReading,
    ReadPodcast,
    ReadWater,
    ReadMorning,
    ReadSleep,
    ReadPeople,
    ReadPerson,
    ReadMoney,
    ReadChat,
    ReadNudges,
    ReadClaude,
    ReadScreen,
    ReadChatLink
  ]
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.void))
}

export const live = Layer.mergeAll(
  ReadGym.layer,
  ReadFood.layer,
  ReadHealth.layer,
  ReadGerman.layer,
  ReadReading.layer,
  ReadPodcast.layer,
  ReadWater.layer,
  ReadSleep.layer,
  NoteSleep.layer,
  ReadMorning.layer,
  MarkMorning.layer,
  Drink.layer,
  NoteReading.layer,
  ReadPeople.layer,
  ReadPerson.layer,
  NotePeople.layer,
  ReadMoney.layer,
  ManageMoney.layer,
  ReadChat.layer,
  Ask.layer,
  TidyChat.layer,
  ReadNudges.layer,
  SetNudges.layer,
  TryNudge.layer,
  ReadClaude.layer,
  AllowClaude.layer,
  StopClaude.layer,
  UndoClaude.layer,
  ReadScreen.layer,
  ReadChatLink.layer,
  KeepChatLink.layer,
  AllowPhone.layer,
  StopPhone.layer,
  Learn.layer,
  Eat.layer,
  NewId.layer,
  SignIn.layer,
  SignOut.layer,
  Act.layer,
  AddDevice.layer,
  LookAgain.layer
).pipe(Layer.provide(Client.layer), Layer.provide(FetchHttpClient.layer))
