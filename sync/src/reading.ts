// Reading: the book you are in, and how many pages each night.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { Book, Reading, ReadingAction, ReadingDay } from "./api.ts"
import { marked } from "./food.ts"

const FINISHED = 24

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  const [current] = yield* sql<Book>`
    SELECT id, title, pages, started, before + coalesce((SELECT sum(pages) FROM nights WHERE book = books.id), 0) AS read
    FROM books WHERE ended IS NULL ORDER BY started DESC, rowid DESC LIMIT 1
  `
  const reading: Reading = {
    current: current ?? null,
    noted: (yield* sql<{ book: string; title: string; pages: number; claude: number }>`
      SELECT book, title, nights.pages AS pages, EXISTS (
        SELECT 1 FROM claude_notes AS by WHERE kind = 'reading' AND by.day = nights.day AND by.book = nights.book AND value = nights.pages
      ) AS claude FROM nights JOIN books ON books.id = book WHERE day = ${day} ORDER BY nights.rowid
    `).map(marked),
    finished: yield* sql<Reading["finished"][number]>`
      SELECT id, title, ended AS day FROM books WHERE finished = 1 ORDER BY ended DESC, rowid DESC LIMIT ${FINISHED}
    `
  }
  return reading
})

export const act = Effect.fnUntraced(function* (action: ReadingAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "Start": {
      // One book at a time.
      yield* sql`
        INSERT OR IGNORE INTO books (id, title, pages, before, started)
        SELECT ${action.id}, ${action.title}, ${action.pages}, ${action.before}, ${action.day}
        WHERE NOT EXISTS (SELECT 1 FROM books WHERE ended IS NULL)
      `
      return
    }
    case "Change": {
      yield* sql`UPDATE books SET title = ${action.title}, pages = ${action.pages} WHERE id = ${action.book}`
      return
    }
    case "Note": {
      // Noted again, it replaces what was there.
      yield* action.pages === 0
        ? sql`DELETE FROM nights WHERE day = ${action.day} AND book = ${action.book}`
        : sql`
          INSERT OR REPLACE INTO nights (day, book, pages)
          SELECT ${action.day}, id, ${action.pages} FROM books WHERE id = ${action.book}
        `
      return
    }
    case "End": {
      yield* sql`
        UPDATE books SET ended = ${action.day}, finished = ${action.finished ? 1 : 0} WHERE id = ${action.book} AND ended IS NULL
      `
      return
    }
    case "Reopen": {
      yield* sql`
        UPDATE books SET ended = NULL, finished = 0
        WHERE id = ${action.book} AND NOT EXISTS (SELECT 1 FROM books WHERE ended IS NULL)
      `
      return
    }
  }
})

/** What devices need to know, for the points. Which books they were stays in the database. */
export const days = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql<ReadingDay>`
    SELECT day, sum(pages) AS pages, sum(finished) AS finished FROM (
      SELECT day, pages, 0 AS finished FROM nights
      UNION ALL SELECT ended, 0, 1 FROM books WHERE finished = 1
    ) GROUP BY day ORDER BY day
  `
})

/** On a device: takes that over. */
export const keep = Effect.fnUntraced(
  function* (days: ReadonlyArray<ReadingDay>) {
    const sql = yield* SqlClient.SqlClient
    yield* sql`DELETE FROM reading`
    yield* sql`
    INSERT INTO reading (day, pages, finished)
    SELECT value ->> 'day', value ->> 'pages', value ->> 'finished' FROM json_each(${JSON.stringify(days)})
  `
  },
  (effect) => Effect.flatMap(SqlClient.SqlClient, (sql) => sql.withTransaction(effect))
)

export * as ReadingStore from "./reading.ts"
