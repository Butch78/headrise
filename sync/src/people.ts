// The people you want to stay in touch with, and when you last were.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { PeopleAction, Person, PersonNotes } from "./api.ts"

const person = (sql: SqlClient.SqlClient) =>
  sql.literal(
    "id, name, about, birthday, born, every, since, (SELECT max(day) FROM contacts WHERE person = people.id) AS last"
  )

export const read = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql<Person>`SELECT ${person(sql)} FROM people ORDER BY name COLLATE NOCASE, rowid`
})

export const readOne = Effect.fnUntraced(function* (id: string) {
  const sql = yield* SqlClient.SqlClient
  const [found] = yield* sql<Person>`SELECT ${person(sql)} FROM people WHERE id = ${id}`
  if (found === undefined) {
    return null
  }
  const notes: PersonNotes = {
    person: found,
    contacts: yield* sql<PersonNotes["contacts"][number]>`
      SELECT id, day, note FROM contacts WHERE person = ${id} ORDER BY day DESC, rowid DESC
    `
  }
  return notes
})

export const act = Effect.fnUntraced(function* (action: PeopleAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "Add": {
      yield* sql`
        INSERT OR IGNORE INTO people (id, name, about, birthday, born, every, since)
        VALUES (${action.id}, ${action.name}, ${action.about}, ${action.birthday}, ${action.born}, ${action.every}, ${action.day})
      `
      // The person's own id, so that sending it twice notes it once.
      if (action.last !== null) {
        yield* sql`INSERT OR IGNORE INTO contacts (id, person, day, note) VALUES (${action.id}, ${action.id}, ${action.last}, '')`
      }
      return
    }
    case "Change": {
      yield* sql`
        UPDATE people SET name = ${action.name}, about = ${action.about}, birthday = ${action.birthday}, born = ${action.born}, every = ${action.every}
        WHERE id = ${action.id}
      `
      return
    }
    case "Remove": {
      // The notes first: if the second step fails, the person is still there to remove again.
      yield* sql`DELETE FROM contacts WHERE person = ${action.id}`
      yield* sql`DELETE FROM people WHERE id = ${action.id}`
      return
    }
    case "Contact": {
      yield* sql`
        INSERT OR IGNORE INTO contacts (id, person, day, note)
        SELECT ${action.id}, id, ${action.day}, ${action.note} FROM people WHERE id = ${action.person}
      `
      return
    }
    case "RemoveContact": {
      yield* sql`DELETE FROM contacts WHERE id = ${action.id}`
      return
    }
  }
})

export * as PeopleStore from "./people.ts"
