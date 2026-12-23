import { NodeHttpServer } from "@effect/platform-node"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { expect, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http"
import { SqlClient } from "effect/sql"
import { mkdtempSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { History } from "../src/history.ts"
import * as Server from "../src/server.ts"
import { authorize, client, push } from "../src/sync.ts"

const token = Redacted.make("right")
const folder = mkdtempSync(join(tmpdir(), "headrise-sync-"))

const database = (name: string, schema: string) => {
  const filename = join(folder, name)
  const db = new DatabaseSync(filename)
  db.exec(readFileSync(new URL(schema, import.meta.url), "utf8"))
  db.close()
  return SqliteClient.layer({ filename })
}

/** The Worker's code on a real local port, over its real tables. */
const server = (name: string) =>
  HttpRouter.serve(Server.layer(token), { disableLogger: true }).pipe(
    Layer.provide(database(name, "../migrations/0001_checks.sql")),
    Layer.provideMerge(NodeHttpServer.layerTest)
  )

const id = (n: number) => n.toString(16).padStart(32, "0")
const midnight = Date.UTC(2026, 11, 23)

/** A device's history, in the tables the monitor makes. */
const device = (name: string, count: number, from = 0) => {
  const local = database(`${name}.db`, "../../src/history.sql")
  const filled = Layer.effectDiscard(Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    for (let n = 0; n < count; n++) {
      yield* sql`INSERT INTO checks (id, device, at, state, why) VALUES
        (${id(from + n)}, ${name}, ${midnight + n * 60_000}, ${n % 4 === 0 ? "slipped" : "good"}, ${"it's low"})`
    }
  }))
  return Layer.mergeAll(History.layer, filled).pipe(Layer.provide(local))
}

const days = Effect.gen(function*() {
  return yield* (yield* client("")).history.days({ query: { since: 0, offset: 60 } })
})

it.effect("sends each check once, from several devices", () =>
  Effect.gen(function*() {
    const laptop = device("laptop", 450)
    yield* Effect.gen(function*() {
      expect(yield* push("")).toBe(450)
      expect(yield* push("")).toBe(0)
    }).pipe(Effect.provide(laptop))
    expect(yield* push("").pipe(Effect.provide(device("desk", 8, 1000)))).toBe(8)
    expect(yield* days).toEqual([
      { day: "2026-12-23", device: "desk", seen: 8, good: 6 },
      { day: "2026-12-23", device: "laptop", seen: 450, good: 337 }
    ])
  }).pipe(Effect.provide(authorize(Effect.succeed(token))), Effect.provide(server("a"))))

it.effect("ignores checks it already has", () =>
  Effect.gen(function*() {
    const api = yield* client("")
    const check = { id: id(1), device: "laptop", at: midnight, state: "good" as const, why: "" }
    yield* api.history.send({ payload: { checks: [check] } })
    yield* api.history.send({ payload: { checks: [check, { ...check, id: id(2) }] } })
    expect((yield* days)[0]?.seen).toBe(2)
  }).pipe(Effect.provide(authorize(Effect.succeed(token))), Effect.provide(server("b"))))

it.effect("keeps checks for later when the token is wrong", () =>
  Effect.gen(function*() {
    yield* Effect.gen(function*() {
      const error = yield* Effect.flip(push(""))
      expect(error._tag).toBe("Unauthorized")
      expect((yield* (yield* History.Service).unsent()).length).toBe(3)
    }).pipe(Effect.provide(device("stranger", 3)))
  }).pipe(Effect.provide(authorize(Effect.succeed(Redacted.make("wrong")))), Effect.provide(server("c"))))

it.effect("turns away bad requests", () =>
  Effect.gen(function*() {
    const http = yield* HttpClient.HttpClient
    const status = (request: HttpClientRequest.HttpClientRequest) =>
      http.execute(request).pipe(Effect.map((response) => response.status))
    const post = (body: unknown) =>
      HttpClientRequest.post("/checks").pipe(
        HttpClientRequest.bearerToken("right"),
        HttpClientRequest.bodyJsonUnsafe(body)
      )
    expect(yield* status(HttpClientRequest.get("/days?since=0&offset=0"))).toBe(401)
    expect(yield* status(post({ checks: [{ id: "x'; DROP TABLE checks", device: "a", at: 1, state: "good", why: "" }] }))).toBe(400)
    expect(yield* status(post({ checks: [{ id: id(1), device: "a", at: 1, state: "dancing", why: "" }] }))).toBe(400)
    expect(yield* status(post({ checks: [] }))).toBe(200)
  }).pipe(Effect.provide(server("d"))))
